// The unmodified upstream files are built as one freestanding object.
// Keep their macros and internal identifiers out of application code.
#include "core/def.c"
#include "core/dns.c"
#include "core/inet_chksum.c"
#include "core/init.c"
#include "core/ip.c"
#include "core/mem.c"
#include "core/memp.c"
#include "core/netif.c"
#include "core/pbuf.c"
#include "core/tcp.c"
#include "core/tcp_in.c"
#include "core/tcp_out.c"
#include "core/timeouts.c"
#include "core/udp.c"
#include "core/ipv4/acd.c"
#include "core/ipv4/dhcp.c"
#include "core/ipv4/etharp.c"
#include "core/ipv4/icmp.c"
#include "core/ipv4/ip4.c"
#include "core/ipv4/ip4_addr.c"
#include "core/ipv6/ethip6.c"
#include "core/ipv6/icmp6.c"
#include "core/ipv6/inet6.c"
#include "core/ipv6/ip6.c"
#include "core/ipv6/ip6_addr.c"
#include "core/ipv6/mld6.c"
#include "core/ipv6/nd6.c"
#include "netif/ethernet.c"

#include "stack.h"

static struct netif ethernet;
static struct dhcp lease;
static unsigned milliseconds;
static int started, active;
static unsigned link_mtu;
static u8_t mac_address[6];
static ip_addr_t preferred_dns;

u32_t sys_now(void) {
    return milliseconds;
}

static err_t send_frame(struct netif *link, struct pbuf *p) {
    u8_t frame[1536];
    if (p->tot_len > sizeof(frame) || pbuf_copy_partial(p, frame, p->tot_len, 0) != p->tot_len)
        return ERR_BUF;
    return vf_net_send(frame, p->tot_len) ? ERR_OK : ERR_MEM;
}

static err_t link_init(struct netif *link) {
    link->name[0] = 'v';
    link->name[1] = 'f';
    link->output = etharp_output;
    link->output_ip6 = ethip6_output;
    link->linkoutput = send_frame;
    link->hwaddr_len = 6;
    memcpy(link->hwaddr, mac_address, 6);
    link->mtu = link_mtu;
    link->flags = NETIF_FLAG_BROADCAST | NETIF_FLAG_ETHARP | NETIF_FLAG_ETHERNET | NETIF_FLAG_MLD6;
    return ERR_OK;
}

void vf_net_input(const void *frame, unsigned bytes) {
    if (!active || bytes < 14 || bytes > 1536) return;
    struct pbuf *p = pbuf_alloc(PBUF_RAW, bytes, PBUF_POOL);
    if (p && (pbuf_take(p, frame, bytes) != ERR_OK || ethernet.input(p, &ethernet) != ERR_OK)) pbuf_free(p);
}

int vf_net_begin(const unsigned char *mac, unsigned mtu, const NetOptions *options) {
    if (active || mtu < 1280) return 0;
    ip4_addr_t ip = {0}, mask = {0}, gw = {0};
    if (!options->dhcp && (!ip4addr_aton(options->address, &ip) || !ip4addr_aton(options->netmask, &mask) ||
                           !ip4addr_aton(options->gateway, &gw)))
        return 0;
    ip_addr_set_zero(&preferred_dns);
    if (options->resolver && options->resolver[0] && !ipaddr_aton(options->resolver, &preferred_dns))
        return 0;
    if (!started) {
        lwip_init();
        started = 1;
    }
    memset(&ethernet, 0, sizeof(ethernet));
    link_mtu = LWIP_MIN(mtu, 1500);
    memcpy(mac_address, mac, sizeof(mac_address));
    if (!netif_add(&ethernet, &ip, &mask, &gw, NULL, link_init, ethernet_input)) return 0;
    netif_set_default(&ethernet);
    netif_create_ip6_linklocal_address(&ethernet, 1);
    netif_set_ip6_autoconfig_enabled(&ethernet, 1);
    netif_set_up(&ethernet);
    netif_set_link_up(&ethernet);
    active = 1;
    if (options->dhcp) {
        dhcp_set_struct(&ethernet, &lease);
        if (dhcp_start(&ethernet) != ERR_OK) {
            vf_net_stop();
            return 0;
        }
    }
    if (!ip_addr_isany(&preferred_dns)) dns_setserver(0, &preferred_dns);
    return 1;
}

void vf_net_tick(unsigned now) {
    milliseconds = now;
    if (started) sys_check_timeouts();
    if (active && !ip_addr_isany(&preferred_dns)) dns_setserver(0, &preferred_dns);
}

int vf_net_address(NetAddress *out) {
    memset(out, 0, sizeof(*out));
    if (!active) return 0;
    if (!ip4_addr_isany(netif_ip4_addr(&ethernet))) {
        ip4addr_ntoa_r(netif_ip4_addr(&ethernet), out->ip, sizeof(out->ip));
        ip4addr_ntoa_r(netif_ip4_netmask(&ethernet), out->netmask, sizeof(out->netmask));
        ip4addr_ntoa_r(netif_ip4_gw(&ethernet), out->gateway, sizeof(out->gateway));
    }
    for (int i = 1; i < LWIP_IPV6_NUM_ADDRESSES; i++) {
        if (ip6_addr_ispreferred(netif_ip6_addr_state(&ethernet, i))) {
            ip6addr_ntoa_r(netif_ip6_addr(&ethernet, i), out->ipv6, sizeof(out->ipv6));
            break;
        }
    }
    const ip_addr_t *resolver = dns_getserver(0);
    if (!ip_addr_isany(resolver)) ipaddr_ntoa_r(resolver, out->dns, sizeof(out->dns));
    return out->ip[0] || out->ipv6[0];
}

void vf_net_stop(void) {
    if (!active) return;
    for (int i = 0; i < VF_CHANNELS; i++)
        vf_socket_stop(i);
    if (netif_dhcp_data(&ethernet)) {
        dhcp_release_and_stop(&ethernet);
        dhcp_remove_struct(&ethernet);
    }
    netif_set_down(&ethernet);
    netif_set_link_down(&ethernet);
    netif_remove(&ethernet);
    for (int i = 0; i < DNS_MAX_SERVERS; i++)
        dns_setserver(i, NULL);
    active = 0;
}

typedef struct {
    struct tcp_pcb *pcb;
    struct pbuf *pending;
    uintptr_t ticket;
    u16_t port;
    int state;
} Channel;
static Channel channels[VF_CHANNELS];
static uintptr_t next_ticket;

static int socket_error(err_t status) {
    switch (status) {
    case ERR_MEM:
        return TCP_NO_MEMORY;
    case ERR_RTE:
        return TCP_NO_ROUTE;
    case ERR_RST:
        return TCP_REFUSED;
    default:
        return TCP_RESET;
    }
}

static void socket_fault(void *ctx, err_t status) {
    Channel *c = ctx;
    c->pcb = NULL; // lwIP has already freed the PCB.
    c->state = socket_error(status);
}
static err_t socket_ready(void *ctx, struct tcp_pcb *pcb, err_t status) {
    Channel *c = ctx;
    c->state = status == ERR_OK ? TCP_CONNECTED : socket_error(status);
    return ERR_OK;
}
static err_t socket_receive(void *ctx, struct tcp_pcb *pcb, struct pbuf *p, err_t status) {
    Channel *c = ctx;
    if (!p) {
        c->state = TCP_EOF;
        return ERR_OK;
    }
    // Leave the receive window closed over unread data. At most TCP_WND
    // bytes are queued per channel, including when a decoder is paused.
    if (c->pending)
        pbuf_cat(c->pending, p);
    else
        c->pending = p;
    return ERR_OK;
}

static void resolved(const char *name, const ip_addr_t *ip, void *arg) {
    // DNS can outlive a cancelled fetch. Never deliver its callback to a
    // newer request, even if the same channel was immediately reused.
    Channel *c = &channels[(uintptr_t)arg % VF_CHANNELS];
    if (c->ticket != (uintptr_t)arg || c->state != TCP_LOOKUP) return;
    if (!ip || ip_addr_isany(ip) || ip_addr_ismulticast(ip) || ip_addr_isbroadcast(ip, &ethernet)) {
        c->state = TCP_UNKNOWN_HOST;
        return;
    }
    c->pcb = tcp_new_ip_type(IP_GET_TYPE(ip));
    if (!c->pcb) {
        c->state = TCP_NO_MEMORY;
        return;
    }
    tcp_arg(c->pcb, c);
    tcp_err(c->pcb, socket_fault);
    tcp_recv(c->pcb, socket_receive);
    tcp_nagle_disable(c->pcb);
    c->state = TCP_DIALING;
    err_t e = tcp_connect(c->pcb, ip, c->port, socket_ready);
    if (e != ERR_OK) c->state = socket_error(e);
}

void vf_socket_start(int id, const char *host, unsigned short port) {
    Channel *c = &channels[id];
    vf_socket_stop(id);
    c->port = port;
    c->state = TCP_LOOKUP;
    c->ticket = (++next_ticket) * VF_CHANNELS + id;
    ip_addr_t ip;
    if (ipaddr_aton(host, &ip)) {
        resolved(host, &ip, (void *)c->ticket);
        return;
    }
    if (ip_addr_isany(dns_getserver(0))) {
        c->state = TCP_NO_DNS;
        return;
    }
    err_t status = dns_gethostbyname_addrtype(
        host, &ip, resolved, (void *)c->ticket,
        ip4_addr_isany(netif_ip4_addr(&ethernet)) ? LWIP_DNS_ADDRTYPE_IPV6 : LWIP_DNS_ADDRTYPE_IPV4_IPV6);
    if (status == ERR_OK)
        resolved(host, &ip, (void *)c->ticket);
    else if (status != ERR_INPROGRESS)
        c->state = TCP_UNKNOWN_HOST;
}

void vf_socket_stop(int id) {
    Channel *c = &channels[id];
    if (c->pending) pbuf_free(c->pending);
    if (c->pcb) {
        tcp_arg(c->pcb, NULL);
        tcp_recv(c->pcb, NULL);
        tcp_err(c->pcb, NULL);
        if (c->state != TCP_EOF || tcp_close(c->pcb) != ERR_OK) tcp_abort(c->pcb);
    }
    memset(c, 0, sizeof(*c));
}

int vf_socket_status(int id) {
    return channels[id].state;
}

int vf_socket_read(int id, unsigned char *dest, unsigned bytes) {
    Channel *c = &channels[id];
    if (!c->pending) return c->state == TCP_EOF ? -1 : c->state > TCP_EOF ? -2 : 0;
    u16_t n = LWIP_MIN(c->pending->tot_len, bytes);
    if (pbuf_copy_partial(c->pending, dest, n, 0) != n) return -2;
    c->pending = pbuf_free_header(c->pending, n);
    if (c->pcb) tcp_recved(c->pcb, n);
    return n;
}

int vf_socket_write(int id, const unsigned char *data, unsigned bytes) {
    Channel *c = &channels[id];
    if (c->state != TCP_CONNECTED || !c->pcb) return -1;
    u16_t n = LWIP_MIN(bytes, tcp_sndbuf(c->pcb));
    if (!n) return 0;
    err_t status = tcp_write(c->pcb, data, n, TCP_WRITE_FLAG_COPY);
    if (status == ERR_MEM) return 0;
    if (status != ERR_OK) return -1;
    tcp_output(c->pcb);
    return n;
}
