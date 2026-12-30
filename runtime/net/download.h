#pragma once
// A HEAD operation establishes a size and final URL. Nothing is written
// until save() selects a writable volume and GET matches the metadata.
enum { DL_WINDOW = 128 * 1024, DL_BLOCK = 64 * 1024 };
static struct {
    WebRequest *request;
    Text status, error;
    u16 name[16], type[128], url[URL_LIMIT + 1];
    char etag[256];
    u64 total, written;
    int active, ready, checked, report;
#ifndef PREVIEW
    Handle handle;
    Volume *volume;
    File *file;
    Text extension;
#endif
} download = {.status = L"idle", .error = L""};

#ifndef PREVIEW
static int download_attached(void) {
    return download.handle && protocol(download.handle, &volume_id) == download.volume;
}
// 1 means available. Any error other than EFI_NOT_FOUND stops selection.
static int download_unused(File *root, Text name) {
    File *existing = 0;
    Status s = root->open(root, &existing, name, 1, 0);
    if (!s) {
        existing->close(existing);
        return 0;
    }
    return s == 0x800000000000000eULL ? 1 : -1;
}
static Text download_reserve(File *root) {
    VolumeInfo drive = {0};
    u64 len = sizeof drive;
    if (!root->info || root->info(root, &volume_info_id, &len, &drive) || len < 38 || drive.readonly)
        return L"Cannot check writable space";
    if (drive.available < download.total + 65536) return L"Not enough free space";
    u16 part[] = L"VFD00001.TMP";
    copy(download.name, part, COUNT(download.name));
    copy(download.name + 9, download.extension, 4);
    for (int id = 1; id <= 999; id++) {
        int n = id;
        for (int p = 7; p >= 5; --p) {
            download.name[p] = part[p] = '0' + n % 10;
            n /= 10;
        }
        int a = download_unused(root, part), b = download_unused(root, download.name);
        if (a < 0 || b < 0) return L"Cannot check destination names";
        if (!a || !b) continue;
        File *target = 0;
        if (root->open(root, &target, part, 0x8000000000000003ULL, 0)) return L"Cannot create temporary file";
        FileInfo info = {0};
        len = sizeof info;
        if (!target->write || !target->remove || !target->info || !target->set_info || !target->flush ||
            target->info(target, &file_info_id, &len, &info) || len < 82 || info.size ||
            (info.attributes & 0x11)) {
            target->close(target);
            return L"Cannot verify a new empty file";
        }
        download.file = target;
        return 0;
    }
    return L"No free download names";
}
static Text download_create(void) {
    File *root = 0;
    if (!download_attached() || download.volume->root(download.volume, &root)) return L"Volume not available";
    Text error = download_reserve(root);
    root->close(root);
    return error;
}
static Text download_commit(void) {
    File *f = download.file, *root = 0;
    if (!download_attached()) return L"Volume removed";
    FileInfo info = {0};
    u64 len = sizeof info;
    if (f->flush(f) || f->info(f, &file_info_id, &len, &info) || len < 82 || info.size != download.total)
        return L"Cannot confirm file size";
    if (download.volume->root(download.volume, &root)) return L"Cannot check final name";
    int unused = download_unused(root, download.name);
    root->close(root);
    if (unused != 1) return L"Destination no longer available";
    copy(info.name, download.name, COUNT(info.name));
    info.record_size = __builtin_offsetof(FileInfo, name) + (length(info.name) + 1) * sizeof(u16);
    if (f->set_info(f, &file_info_id, info.record_size, &info)) return L"Cannot rename completed file";
    download.file = 0;
    Status flushed = f->flush(f), closed = f->close(f);
    return flushed || closed ? L"Check the saved file on disk" : 0;
}
#endif
static void download_finish(Text status, Text error) {
    web_release(download.request);
    download.request = 0;
    download.active = download.ready = 0;
#ifndef PREVIEW
    // EFI_FILE_PROTOCOL.Delete closes this exact handle, even on failure.
    // Never open a path to clean up a cancelled or interrupted operation.
    if (download.file) {
        if (!download_attached() || download.file->remove(download.file)) {
            status = L"error";
            error = L"Check the volume for a leftover .TMP file";
        }
        download.file = 0;
        download.name[0] = 0;
    }
    download.handle = 0;
    download.volume = 0;
#endif
    download.status = status;
    download.error = error ? error : L"";
}
static void download_fail(Text error) {
    download_finish(L"error", error);
}
static void download_cancel(void) {
    if (download.active || download.ready) download_finish(L"cancelled", 0);
}
static void download_prepare(Text url) {
    if (download.active || fault) return;
    u16 copy_url[URL_LIMIT + 1];
    if (length(url) > URL_LIMIT) return download_fail(L"URL too long");
    copy(copy_url, url, COUNT(copy_url));
    memset(&download, 0, sizeof download);
    WebRequest *r = download.request = web_acquire();
    if (!r) return download_fail(L"No free HTTP channel");
    download.active = 1;
    download.status = L"checking";
    download.error = L"";
    web_start(r, copy_url, WEB_HEAD, NET_TIMEOUT, DL_WINDOW, 5);
    if (r->state == HTTP_FAILED) download_fail(r->error);
}
static void download_start(void) {
    WebRequest *r = download.request = web_acquire();
    if (!r) return download_fail(L"No free HTTP channel");
    download.active = 1;
    download.ready = 0;
    download.checked = 0;
    download.error = L"";
    download.status = L"verifying";
    r->flowing = 1;
    web_start(r, download.url, WEB_GET, NET_TIMEOUT, DL_WINDOW, -1);
    if (r->state == HTTP_FAILED) download_fail(r->error);
}
static void download_verify(void) {
    if (download.ready && !fault) download_start();
}
static void download_save(int index, Text ext) {
    if (!download.ready || fault) return;
#ifdef PREVIEW
    download.error = L"Preview cannot write to disks. Use verify()";
#else
    if ((u32)index >= (u32)sys.volume_count || sys.volumes[index].read_only) {
        download.error = L"Choose a writable volume";
        return;
    }
    Handle h = sys.volumes[index].handle;
    Volume *v = h ? protocol(h, &volume_id) : 0;
    if (!v) {
        download.error = L"Volume unavailable";
        return;
    }
    download_start();
    if (!download.active) return;
    download.volume = v;
    download.handle = h;
    download.extension = ext;
    download.status = L"saving";
#endif
}
static void download_describe(WebRequest *r) {
    if (r->status != 200 || !r->has_size || !r->length || r->length > 0xffffffffULL)
        return download_fail(L"Use HEAD and GET with a size from 1 byte to 4 GiB minus 1 byte");
    if (!net_decode(download.url, COUNT(download.url), (const u8 *)r->url.text, web_length(r->url.text)))
        return download_fail(L"Invalid download URL");
    WebField type = web_field(r, "Content-Type"), tag = web_field(r, "ETag");
    if (type.ptr && !net_decode(download.type, COUNT(download.type), (const u8 *)type.ptr, type.len))
        download.type[0] = 0;
    if (tag.ptr && !web_copy(download.etag, COUNT(download.etag), tag.ptr, tag.len))
        return download_fail(L"ETag too long");
    download.total = r->length;
    download_finish(L"ready", 0);
    download.ready = 1;
}
static Text download_validate(WebRequest *r) {
    // HEAD established a positive total. A missing GET length is zero,
    // even when the preview reads the decoded stream through EOF.
    if (r->status != 200 || r->length != download.total) return L"Download size changed";
    WebField tag = web_field(r, "ETag");
    int n = web_length(download.etag);
    if (n && (!tag.ptr || n != tag.len || memcmp(tag.ptr, download.etag, n)))
        return L"Download version changed";
#ifndef PREVIEW
    if (download.volume) return download_create();
#endif
    return 0;
}
static int download_step(int ms) {
    WebRequest *r = download.request;
    if (!r) return 0;
    if (fault || r->state == HTTP_FAILED) {
        download_fail(fault ? L"Component stopped" : r->error);
        return 1;
    }
    if (r->method == WEB_HEAD) {
        if (!web_terminal(r)) return 0;
        download_describe(r);
        return 1;
    }
    if (!r->mode && !web_terminal(r)) return 0;
    if (!download.checked) {
        Text error = download_validate(r);
        if (error) {
            download_fail(error);
            return 1;
        }
        download.checked = 1;
    }
    if (r->received > download.total) {
        download_fail(L"Download size changed");
        return 1;
    }
    int count = min_i(DL_BLOCK, r->used);
    if (count) {
#ifndef PREVIEW
        if (download.file) {
            u64 n = count;
            File *f = download.file;
            if (!download_attached() || f->write(f, &n, r->data) || n != (u64)count) {
                download_fail(L"Cannot write download");
                return 1;
            }
        }
#endif
        web_drain(r, count);
        download.written += count;
    }
    if (!r->used && r->state == HTTP_DONE) {
        if (download.written != download.total) {
            download_fail(L"Incomplete download");
            return 1;
        }
#ifndef PREVIEW
        if (download.file) {
            Text error = download_commit();
            if (error)
                download_fail(error);
            else
                download_finish(L"saved", 0);
            return 1;
        }
#endif
        download_finish(L"verified", 0);
        return 1;
    }
    download.report += ms;
    if (download.report < 100) return 0;
    download.report %= 100;
    return 1;
}
