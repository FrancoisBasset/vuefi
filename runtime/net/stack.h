#pragma once
// Only the Ethernet adapter and clock depend on UEFI. The TCP/IP stack
// doesn't know anything about a framebuffer, the Vue compiler or storage.
#define VF_CHANNELS 8
typedef struct {
    int dhcp;
    const char *address, *netmask, *gateway, *resolver;
} NetOptions;
typedef struct {
    char ip[16], netmask[16], gateway[16], ipv6[48], dns[48];
} NetAddress;
enum {
    TCP_IDLE,
    TCP_LOOKUP,
    TCP_DIALING,
    TCP_CONNECTED,
    TCP_EOF,
    TCP_NO_DNS,
    TCP_UNKNOWN_HOST,
    TCP_NO_ROUTE,
    TCP_REFUSED,
    TCP_RESET,
    TCP_NO_MEMORY
};
int vf_net_begin(const unsigned char *mac, unsigned mtu, const NetOptions *options);
int vf_net_address(NetAddress *out);
void vf_net_input(const void *frame, unsigned bytes);
void vf_net_tick(unsigned now);
void vf_net_stop(void);
void vf_socket_start(int id, const char *host, unsigned short port);
void vf_socket_stop(int id);
int vf_socket_status(int id);
int vf_socket_read(int id, unsigned char *dest, unsigned bytes);
int vf_socket_write(int id, const unsigned char *data, unsigned bytes);
unsigned vf_net_random(void);
int vf_net_send(const unsigned char *frame, unsigned bytes);
