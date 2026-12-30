// SPDX-License-Identifier: MIT
#pragma once
#include "../uefi/session.h"
#include "time.h"

static const SessionLink *session;
static int session_time(Time *out) {
    return session_date(out, session->millis());
}

// The station already has one lwIP interface, an address and DNS servers.
// All HTTP and TLS code uses those same sockets. No parallel DHCP client.
int vf_net_address(NetAddress *out) {
    return session->address(out);
}
void vf_socket_start(int id, const char *host, u16 port) {
    session->start(id, host, port);
}
void vf_socket_stop(int id) {
    session->stop(id);
}
int vf_socket_status(int id) {
    return session->status(id);
}
int vf_socket_read(int id, u8 *dest, unsigned bytes) {
    return session->read(id, dest, bytes);
}
int vf_socket_write(int id, const u8 *data, unsigned bytes) {
    return session->write(id, data, bytes);
}
