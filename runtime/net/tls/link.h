#pragma once
enum {
    TLS_AGAIN,
    TLS_READY,
    TLS_NO_ENTROPY,
    TLS_NO_CLOCK,
    TLS_NO_ROOTS,
    TLS_HANDSHAKE_FAILED,
    TLS_UNKNOWN_ISSUER,
    TLS_WRONG_HOST,
    TLS_TIME_INVALID,
    TLS_CERTIFICATE_REJECTED,
    TLS_NO_MEMORY
};
int vf_tls_error(void);
int vf_tls_connect(int id, const char *host);
int vf_tls_read(int id, unsigned char *data, unsigned bytes);
int vf_tls_write(int id, const unsigned char *data, unsigned bytes);
void vf_tls_stop(int id);
void vf_tls_free(void);
int vf_entropy(unsigned char *out, __SIZE_TYPE__ len);
int vf_calendar(int *year, int *month, int *day, int *hour, int *minute, int *second, int *zone);
unsigned vf_clock(void);
