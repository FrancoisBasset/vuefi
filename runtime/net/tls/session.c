// Transport adapter only. Mbed TLS performs the handshake, record handling,
// key generation, path building, certificate verification and name checks.
#include "link.h"
#include "../stack.h"
#include <string.h>
#include "mbedtls/platform.h"
#include "mbedtls/platform_util.h"
#include "mbedtls/ssl.h"
#include "mbedtls/x509_crt.h"
#include "psa/crypto.h"
#include "trust.h"

typedef struct {
    int id, open, ready;
    mbedtls_ssl_context ssl;
} Session;

static Session sessions[VF_CHANNELS];
static mbedtls_x509_crt anchors;
static mbedtls_ssl_config config;
static int initialized, entropy_failed, detail;
int vf_tls_error(void) {
    return detail;
}

int mbedtls_platform_get_entropy(psa_driver_get_entropy_flags_t flags, size_t *bits, unsigned char *out,
                                 size_t bytes) {
    *bits = 0;
    if (flags) return PSA_ERROR_NOT_SUPPORTED;
    if (!vf_entropy(out, bytes)) {
        entropy_failed = 1;
        return PSA_ERROR_INSUFFICIENT_ENTROPY;
    }
    *bits = bytes * 8;
    return PSA_SUCCESS;
}
mbedtls_ms_time_t mbedtls_ms_time(void) {
    return vf_clock();
}

static int tls_days(int year, int month) {
    static const int days[] = {31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31};
    return days[month - 1] + (month == 2 && !(year % 4) && (year % 100 || !(year % 400)));
}

time_t time(time_t *dest) {
    int year, month, day, hour, minute, second, zone;
    time_t result = -1;
    if (vf_calendar(&year, &month, &day, &hour, &minute, &second, &zone) && year >= 2000 && year <= 9999 &&
        month >= 1 && month <= 12 && day >= 1 && day <= tls_days(year, month) && hour >= 0 && hour < 24 &&
        minute >= 0 && minute < 60 && second >= 0 && second < 60 && zone >= -1440 && zone <= 1440) {
        time_t days = day - 1;
        for (int y = 1970; y < year; y++)
            days += 337 + tls_days(y, 2);
        for (int m = 1; m < month; m++)
            days += tls_days(year, m);
        // UEFI TimeZone is measured from local time to UTC in minutes.
        result = days * 86400 + hour * 3600 + (minute + zone) * 60 + second;
    }
    if (dest) *dest = result;
    return result;
}
struct tm *mbedtls_platform_gmtime_r(const mbedtls_time_t *tt, struct tm *out) {
    if (!tt || !out || *tt < 0 || *tt > 253402300799LL) return NULL;
    int days = (int)(*tt / 86400);
    int year = 1970, month = 1;
    memset(out, 0, sizeof(*out));
    out->tm_wday = (days + 4) % 7;
    while (days >= 337 + tls_days(year, 2)) {
        days -= 337 + tls_days(year, 2);
        year++;
    }
    out->tm_yday = days;
    while (days >= tls_days(year, month)) {
        days -= tls_days(year, month);
        month++;
    }
    out->tm_year = year - 1900;
    out->tm_mon = month - 1;
    out->tm_mday = days + 1;
    out->tm_hour = (int)(*tt / 3600 % 24);
    out->tm_min = (int)(*tt / 60 % 60);
    out->tm_sec = (int)(*tt % 60);
    return out;
}

static int tx(void *s, const unsigned char *bytes, size_t n) {
    int wrote = vf_socket_write(((Session *)s)->id, bytes, (unsigned)n);
    return wrote > 0 ? wrote : wrote == 0 ? MBEDTLS_ERR_SSL_WANT_WRITE : MBEDTLS_ERR_SSL_CONN_EOF;
}
static int rx(void *s, unsigned char *bytes, size_t n) {
    int got = vf_socket_read(((Session *)s)->id, bytes, (unsigned)n);
    return got > 0 ? got : got == 0 ? MBEDTLS_ERR_SSL_WANT_READ : got == -1 ? 0 : MBEDTLS_ERR_SSL_CONN_EOF;
}
static int again(int status) {
    return status == MBEDTLS_ERR_SSL_WANT_READ || status == MBEDTLS_ERR_SSL_WANT_WRITE;
}
static int prepare(void) {
    if (initialized) return TLS_READY;
    entropy_failed = 0;
    if (psa_crypto_init() != PSA_SUCCESS) return entropy_failed ? TLS_NO_ENTROPY : TLS_HANDSHAKE_FAILED;
    mbedtls_x509_crt_init(&anchors);
    mbedtls_ssl_config_init(&config);
    int accepted = 0;
    const unsigned char *cert = certificates;
    for (unsigned i = 0; i < sizeof(cert_sizes) / sizeof(cert_sizes[0]); i++) {
        int parsed = mbedtls_x509_crt_parse_der_nocopy(&anchors, cert, cert_sizes[i]);
        if (!parsed)
            accepted++;
        else
            detail = parsed;
        cert += cert_sizes[i];
    }
    if (!accepted || (custom_trust && accepted != sizeof(cert_sizes) / sizeof(cert_sizes[0]))) {
        vf_tls_free();
        return TLS_NO_ROOTS;
    }
    if (mbedtls_ssl_config_defaults(&config, MBEDTLS_SSL_IS_CLIENT, MBEDTLS_SSL_TRANSPORT_STREAM,
                                    MBEDTLS_SSL_PRESET_DEFAULT) != 0) {
        vf_tls_free();
        return TLS_HANDSHAKE_FAILED;
    }
    mbedtls_ssl_conf_authmode(&config, MBEDTLS_SSL_VERIFY_REQUIRED);
    mbedtls_ssl_conf_ca_chain(&config, &anchors, NULL);
    initialized = 1;
    return TLS_READY;
}
static int failure(Session *s) {
    if (entropy_failed) return TLS_NO_ENTROPY;
    uint32_t flags = mbedtls_ssl_get_verify_result(&s->ssl);
    if (flags == UINT32_MAX || flags == 0) return TLS_HANDSHAKE_FAILED;
    if (flags & MBEDTLS_X509_BADCERT_CN_MISMATCH) return TLS_WRONG_HOST;
    if (flags & MBEDTLS_X509_BADCERT_NOT_TRUSTED) return TLS_UNKNOWN_ISSUER;
    if (flags & (MBEDTLS_X509_BADCERT_EXPIRED | MBEDTLS_X509_BADCERT_FUTURE)) return TLS_TIME_INVALID;
    return TLS_CERTIFICATE_REJECTED;
}
int vf_tls_connect(int id, const char *host) {
    Session *s = &sessions[id];
    detail = 0;
    if (!s->open) {
        if (time(NULL) < 0) return TLS_NO_CLOCK;
        int result = prepare();
        if (result != TLS_READY) return result;
        s->id = id;
        mbedtls_ssl_init(&s->ssl);
        s->open = 1;
        if (!host || !*host || mbedtls_ssl_setup(&s->ssl, &config) || mbedtls_ssl_set_hostname(&s->ssl, host))
            return TLS_NO_MEMORY;
        mbedtls_ssl_set_bio(&s->ssl, s, tx, rx, NULL);
    }
    int rc = mbedtls_ssl_handshake(&s->ssl);
    detail = rc;
    if (again(rc)) return TLS_AGAIN;
    if (rc || mbedtls_ssl_get_verify_result(&s->ssl) != 0 || !mbedtls_ssl_get_peer_cert(&s->ssl))
        return failure(s);
    s->ready = 1;
    return TLS_READY;
}
int vf_tls_read(int id, unsigned char *data, unsigned n) {
    Session *s = &sessions[id];
    if (!s->ready) return -2;
    int rc = mbedtls_ssl_read(&s->ssl, data, n);
    if (again(rc)) return 0;
    if (rc == MBEDTLS_ERR_SSL_PEER_CLOSE_NOTIFY) return -1;
    // A bare TCP EOF cannot terminate an authenticated, close-delimited body.
    return rc > 0 ? rc : -2;
}
int vf_tls_write(int id, const unsigned char *data, unsigned n) {
    Session *s = &sessions[id];
    if (!s->ready) return -1;
    int rc = mbedtls_ssl_write(&s->ssl, data, n);
    return again(rc) ? 0 : rc > 0 ? rc : -1;
}
void vf_tls_stop(int id) {
    Session *s = &sessions[id];
    if (!s->open) return;
    if (s->ready && vf_socket_status(id) == TCP_CONNECTED) (void)mbedtls_ssl_close_notify(&s->ssl);
    mbedtls_ssl_free(&s->ssl);
    s->ready = s->open = 0;
}
void vf_tls_free(void) {
    for (int id = 0; id < VF_CHANNELS; id++)
        vf_tls_stop(id);
    mbedtls_x509_crt_free(&anchors);
    mbedtls_ssl_config_free(&config);
    mbedtls_psa_crypto_free();
    initialized = 0;
}
