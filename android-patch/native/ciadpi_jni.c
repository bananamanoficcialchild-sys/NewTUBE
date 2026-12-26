#include <arpa/inet.h>
#include <errno.h>
#include <netinet/in.h>
#include <signal.h>
#include <stdatomic.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <unistd.h>
#include <jni.h>

#ifdef __ANDROID__
#include <android/log.h>
#define LOGI(...) __android_log_print(ANDROID_LOG_INFO, "AntiBlock", __VA_ARGS__)
#define LOGE(...) __android_log_print(ANDROID_LOG_ERROR, "AntiBlock", __VA_ARGS__)
#else
#define LOGI(...) do { fprintf(stdout, "[AntiBlock] " __VA_ARGS__); fprintf(stdout, "\n"); fflush(stdout); } while (0)
#define LOGE(...) do { fprintf(stderr, "[AntiBlock] " __VA_ARGS__); fprintf(stderr, "\n"); fflush(stderr); } while (0)
#endif

#include "params.h"
#include "proxy.h"

extern int ciadpi_parse_args(int argc, char **argv);
extern void clear_params(void);
extern int optind;
extern int opterr;
#ifdef __ANDROID__
extern int optreset;
#endif

static _Atomic int g_srv_fd = -1;
static char **g_argv = NULL;
static int g_argc = 0;

static void free_saved_argv(void) {
    if (g_argv != NULL) {
        for (int i = 0; i < g_argc; i++) {
            free(g_argv[i]);
        }
        free(g_argv);
        g_argv = NULL;
        g_argc = 0;
    }
}

static void reset_global_params(void) {
    struct params defaults = {
        .await_int = 10,
        .cache_ttl = 100800,
        .ipv6 = 1,
        .resolve = 1,
        .udp = 1,
        .max_open = 512,
        .bfsize = 16384,
        .baddr = {
            .in6 = { .sin6_family = AF_INET6 }
        },
        .laddr = {
            .in = { .sin_family = AF_INET }
        },
        .debug = 0
    };
    params = defaults;
}

JNIEXPORT jint JNICALL
Java_com_liskovsoft_sharedutils_okhttp_NativeCiadpi_nativeCreateSocket(
        JNIEnv *env, jclass cls, jobjectArray jargs) {
    (void)cls;

    if (atomic_load(&g_srv_fd) >= 0) {
        LOGE("nativeCreateSocket called while socket is already active");
        return -1;
    }

    if (jargs == NULL) {
        return -1;
    }

    int argc = (*env)->GetArrayLength(env, jargs);
    if (argc <= 0) {
        return -1;
    }

    clear_params();
    free_saved_argv();
    reset_global_params();

    char **argv = (char **)calloc((size_t)argc + 1, sizeof(char *));
    if (!argv) {
        return -1;
    }

    for (int i = 0; i < argc; i++) {
        jstring jstr = (jstring)(*env)->GetObjectArrayElement(env, jargs, i);
        if (!jstr) {
            for (int j = 0; j < i; j++) free(argv[j]);
            free(argv);
            return -1;
        }
        const char *utf = (*env)->GetStringUTFChars(env, jstr, NULL);
        if (!utf) {
            (*env)->DeleteLocalRef(env, jstr);
            for (int j = 0; j < i; j++) free(argv[j]);
            free(argv);
            return -1;
        }
        argv[i] = strdup(utf);
        (*env)->ReleaseStringUTFChars(env, jstr, utf);
        (*env)->DeleteLocalRef(env, jstr);
        if (!argv[i]) {
            for (int j = 0; j < i; j++) free(argv[j]);
            free(argv);
            return -1;
        }
    }

    /* Reset getopt state before re-parsing args on restart. */
    optind = 1;
    opterr = 0;
#ifdef __ANDROID__
    optreset = 1;
#endif

    /* Keep argv alive for the lifetime of the proxy loop because ciadpi stores optarg pointers. */
    g_argv = argv;
    g_argc = argc;

    int rc = ciadpi_parse_args(argc, argv);
    if (rc != 0) {
        LOGE("ciadpi_parse_args failed with code %d", rc);
        clear_params();
        free_saved_argv();
        return -1;
    }

    /* Force loopback ephemeral port bind (127.0.0.1:0). */
    memset(&params.laddr, 0, sizeof(params.laddr));
    params.laddr.in.sin_family = AF_INET;
    params.laddr.in.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    params.laddr.in.sin_port = 0;

    int fd = listen_socket(&params.laddr);
    if (fd < 0) {
        LOGE("listen_socket failed: errno=%d", errno);
        clear_params();
        free_saved_argv();
        return -1;
    }

    struct sockaddr_in bound;
    socklen_t bound_len = sizeof(bound);
    memset(&bound, 0, sizeof(bound));
    if (getsockname(fd, (struct sockaddr *)&bound, &bound_len) != 0) {
        LOGE("getsockname failed: errno=%d", errno);
        close(fd);
        clear_params();
        free_saved_argv();
        return -1;
    }

    int port = (int)ntohs(bound.sin_port);
    if (port <= 0) {
        close(fd);
        clear_params();
        free_saved_argv();
        return -1;
    }

    atomic_store(&g_srv_fd, fd);
    LOGI("nativeCreateSocket bound on 127.0.0.1:%d (fd=%d)", port, fd);
    return (jint)port;
}

JNIEXPORT jint JNICALL
Java_com_liskovsoft_sharedutils_okhttp_NativeCiadpi_nativeStartLoop(
        JNIEnv *env, jclass cls) {
    (void)env;
    (void)cls;

    int fd = atomic_load(&g_srv_fd);
    if (fd < 0) {
        return -1;
    }

    /* Ignore SIGPIPE only; never touch SIGINT/SIGTERM inside the JVM process. */
    signal(SIGPIPE, SIG_IGN);

    int rc = start_event_loop(fd);
    atomic_store(&g_srv_fd, -1);
    clear_params();
    free_saved_argv();
    return (jint)rc;
}

JNIEXPORT void JNICALL
Java_com_liskovsoft_sharedutils_okhttp_NativeCiadpi_nativeStop(
        JNIEnv *env, jclass cls) {
    (void)env;
    (void)cls;

    int fd = atomic_load(&g_srv_fd);
    if (fd >= 0) {
        shutdown(fd, SHUT_RDWR);
    }
}
