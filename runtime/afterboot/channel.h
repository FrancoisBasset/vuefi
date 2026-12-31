// SPDX-License-Identifier: MIT
#pragma once
#include "../uefi/session.h"
#include "time.h"

static const SessionLink *session;
static int session_time(Time *out) {
    if (!session) return 0;
    return session_date(out, session->millis());
}

// The station supplies the address once the lease is usable. All HTTP
// and TLS code uses its sockets. No parallel DHCP client.
int vf_net_address(NetAddress *out) {
    if (!session) return -1;
    return session->address(out);
}
void vf_socket_start(int id, const char *host, u16 port) {
    if (session) session->start(id, host, port);
}
void vf_socket_stop(int id) {
    if (session) session->stop(id);
}
int vf_socket_status(int id) {
    return session ? session->status(id) : TCP_NO_ROUTE;
}
int vf_socket_read(int id, u8 *dest, unsigned bytes) {
    return session ? session->read(id, dest, bytes) : -1;
}
int vf_socket_write(int id, const u8 *data, unsigned bytes) {
    return session ? session->write(id, data, bytes) : -1;
}
