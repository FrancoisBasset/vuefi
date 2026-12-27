#pragma once
#include <stddef.h>
#include <stdarg.h>
typedef void FILE;
int printf(const char *, ...);
int fprintf(FILE *, const char *, ...);
int snprintf(char *, size_t, const char *, ...);
int vsnprintf(char *, size_t, const char *, va_list);
