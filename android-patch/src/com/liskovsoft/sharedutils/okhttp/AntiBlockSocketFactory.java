package com.liskovsoft.sharedutils.okhttp;

import java.io.FilterOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.Socket;
import java.net.SocketAddress;
import java.net.SocketException;
import java.nio.channels.SocketChannel;

import javax.net.SocketFactory;

/**
 * SocketFactory that splits the initial TLS ClientHello record into small TCP writes.
 *
 * <p>Stateless SNI-based DPI filters often drop or throttle connections when the entire ClientHello
 * (including the server_name extension) arrives in a single TCP segment. Sending the first TLS
 * handshake record across multiple flushed segments keeps every RFC-compliant TLS server working
 * while adding negligible overhead (only the very first write of a TLS socket is split).
 */
public class AntiBlockSocketFactory extends SocketFactory {
    private final SocketFactory mDelegate;

    public AntiBlockSocketFactory() {
        this(SocketFactory.getDefault());
    }

    public AntiBlockSocketFactory(SocketFactory delegate) {
        mDelegate = delegate;
    }

    protected boolean shouldSplit() {
        return true;
    }

    private Socket wrap(Socket socket) {
        return shouldSplit() ? new SplittingSocket(socket) : socket;
    }

    @Override
    public Socket createSocket() throws IOException {
        return wrap(mDelegate.createSocket());
    }

    @Override
    public Socket createSocket(String host, int port) throws IOException {
        return wrap(mDelegate.createSocket(host, port));
    }

    @Override
    public Socket createSocket(String host, int port, InetAddress localHost, int localPort) throws IOException {
        return wrap(mDelegate.createSocket(host, port, localHost, localPort));
    }

    @Override
    public Socket createSocket(InetAddress host, int port) throws IOException {
        return wrap(mDelegate.createSocket(host, port));
    }

    @Override
    public Socket createSocket(InetAddress address, int port, InetAddress localAddress, int localPort) throws IOException {
        return wrap(mDelegate.createSocket(address, port, localAddress, localPort));
    }

    /** Dynamic variant: zero socket wrapping when Anti-block is OFF, splitting when ON. */
    public static final class DynamicAntiBlockSocketFactory extends AntiBlockSocketFactory {
        public DynamicAntiBlockSocketFactory() {
            super();
        }

        @Override
        protected boolean shouldSplit() {
            return AntiBlockHook.isEnabled();
        }
    }

    static boolean isTlsClientHello(byte[] data, int off, int len) {
        return len > 6
                && data[off] == 0x16
                && data[off + 1] == 0x03
                && data[off + 5] == 0x01;
    }

    static int[] computeSplitOffsets(byte[] data, int off, int len) {
        int first = Math.min(2, len - 1);
        int sniMid = findSniHostnameMidpoint(data, off, len);
        int second = sniMid > first && sniMid < len ? sniMid : Math.min(16, len - 1);
        if (second <= first) {
            return new int[] { first };
        }
        return new int[] { first, second };
    }

    static int findSniHostnameMidpoint(byte[] data, int off, int len) {
        int pos = 43;
        if (pos >= len) {
            return -1;
        }
        int sessionIdLen = data[off + pos] & 0xFF;
        pos += 1 + sessionIdLen;
        if (pos + 2 > len) {
            return -1;
        }
        int cipherSuitesLen = readU16(data, off + pos);
        pos += 2 + cipherSuitesLen;
        if (pos + 1 > len) {
            return -1;
        }
        int compressionLen = data[off + pos] & 0xFF;
        pos += 1 + compressionLen;
        if (pos + 2 > len) {
            return -1;
        }
        int extensionsLen = readU16(data, off + pos);
        pos += 2;
        int extensionsEnd = Math.min(len, pos + extensionsLen);
        while (pos + 4 <= extensionsEnd) {
            int extType = readU16(data, off + pos);
            int extLen = readU16(data, off + pos + 2);
            pos += 4;
            if (pos + extLen > extensionsEnd) {
                break;
            }
            if (extType == 0x0000 && extLen >= 5) {
                int listLen = readU16(data, off + pos);
                int nameType = data[off + pos + 2] & 0xFF;
                int nameLen = readU16(data, off + pos + 3);
                int nameStart = pos + 5;
                if (listLen >= nameLen + 3 && nameType == 0x00 && nameLen >= 2 && nameStart + nameLen <= pos + extLen) {
                    return nameStart + (nameLen / 2);
                }
            }
            pos += extLen;
        }
        return -1;
    }

    private static int readU16(byte[] data, int index) {
        return ((data[index] & 0xFF) << 8) | (data[index + 1] & 0xFF);
    }

    static final class SplittingSocket extends Socket {
        private final Socket mDelegate;
        private OutputStream mWrappedOut;

        SplittingSocket(Socket delegate) {
            mDelegate = delegate;
        }

        @Override
        public synchronized OutputStream getOutputStream() throws IOException {
            if (mWrappedOut == null) {
                mWrappedOut = new ClientHelloSplittingOutputStream(mDelegate, mDelegate.getOutputStream());
            }
            return mWrappedOut;
        }

        @Override
        public InputStream getInputStream() throws IOException {
            return mDelegate.getInputStream();
        }

        @Override
        public void connect(SocketAddress endpoint) throws IOException {
            mDelegate.connect(endpoint);
        }

        @Override
        public void connect(SocketAddress endpoint, int timeout) throws IOException {
            mDelegate.connect(endpoint, timeout);
        }

        @Override
        public void bind(SocketAddress bindpoint) throws IOException {
            mDelegate.bind(bindpoint);
        }

        @Override
        public InetAddress getInetAddress() {
            return mDelegate.getInetAddress();
        }

        @Override
        public InetAddress getLocalAddress() {
            return mDelegate.getLocalAddress();
        }

        @Override
        public int getPort() {
            return mDelegate.getPort();
        }

        @Override
        public int getLocalPort() {
            return mDelegate.getLocalPort();
        }

        @Override
        public SocketAddress getRemoteSocketAddress() {
            return mDelegate.getRemoteSocketAddress();
        }

        @Override
        public SocketAddress getLocalSocketAddress() {
            return mDelegate.getLocalSocketAddress();
        }

        @Override
        public SocketChannel getChannel() {
            return mDelegate.getChannel();
        }

        @Override
        public void setTcpNoDelay(boolean on) throws SocketException {
            mDelegate.setTcpNoDelay(on);
        }

        @Override
        public boolean getTcpNoDelay() throws SocketException {
            return mDelegate.getTcpNoDelay();
        }

        @Override
        public void setSoLinger(boolean on, int linger) throws SocketException {
            mDelegate.setSoLinger(on, linger);
        }

        @Override
        public int getSoLinger() throws SocketException {
            return mDelegate.getSoLinger();
        }

        @Override
        public void sendUrgentData(int data) throws IOException {
            mDelegate.sendUrgentData(data);
        }

        @Override
        public void setOOBInline(boolean on) throws SocketException {
            mDelegate.setOOBInline(on);
        }

        @Override
        public boolean getOOBInline() throws SocketException {
            return mDelegate.getOOBInline();
        }

        @Override
        public synchronized void setSoTimeout(int timeout) throws SocketException {
            mDelegate.setSoTimeout(timeout);
        }

        @Override
        public synchronized int getSoTimeout() throws SocketException {
            return mDelegate.getSoTimeout();
        }

        @Override
        public synchronized void setSendBufferSize(int size) throws SocketException {
            mDelegate.setSendBufferSize(size);
        }

        @Override
        public synchronized int getSendBufferSize() throws SocketException {
            return mDelegate.getSendBufferSize();
        }

        @Override
        public synchronized void setReceiveBufferSize(int size) throws SocketException {
            mDelegate.setReceiveBufferSize(size);
        }

        @Override
        public synchronized int getReceiveBufferSize() throws SocketException {
            return mDelegate.getReceiveBufferSize();
        }

        @Override
        public void setKeepAlive(boolean on) throws SocketException {
            mDelegate.setKeepAlive(on);
        }

        @Override
        public boolean getKeepAlive() throws SocketException {
            return mDelegate.getKeepAlive();
        }

        @Override
        public void setTrafficClass(int tc) throws SocketException {
            mDelegate.setTrafficClass(tc);
        }

        @Override
        public int getTrafficClass() throws SocketException {
            return mDelegate.getTrafficClass();
        }

        @Override
        public void setReuseAddress(boolean on) throws SocketException {
            mDelegate.setReuseAddress(on);
        }

        @Override
        public boolean getReuseAddress() throws SocketException {
            return mDelegate.getReuseAddress();
        }

        @Override
        public synchronized void close() throws IOException {
            mDelegate.close();
        }

        @Override
        public void shutdownInput() throws IOException {
            mDelegate.shutdownInput();
        }

        @Override
        public void shutdownOutput() throws IOException {
            mDelegate.shutdownOutput();
        }

        @Override
        public boolean isConnected() {
            return mDelegate.isConnected();
        }

        @Override
        public boolean isBound() {
            return mDelegate.isBound();
        }

        @Override
        public boolean isClosed() {
            return mDelegate.isClosed();
        }

        @Override
        public boolean isInputShutdown() {
            return mDelegate.isInputShutdown();
        }

        @Override
        public boolean isOutputShutdown() {
            return mDelegate.isOutputShutdown();
        }

        @Override
        public String toString() {
            return "SplittingSocket[" + mDelegate + "]";
        }
    }

    static final class ClientHelloSplittingOutputStream extends FilterOutputStream {
        private final Socket mSocket;
        private boolean mFirstWriteHandled;

        ClientHelloSplittingOutputStream(Socket socket, OutputStream out) {
            super(out);
            mSocket = socket;
        }

        @Override
        public void write(int b) throws IOException {
            mFirstWriteHandled = true;
            out.write(b);
        }

        @Override
        public void write(byte[] b, int off, int len) throws IOException {
            if (mFirstWriteHandled) {
                out.write(b, off, len);
                return;
            }
            mFirstWriteHandled = true;
            if (!isTlsClientHello(b, off, len)) {
                out.write(b, off, len);
                return;
            }
            try {
                mSocket.setTcpNoDelay(true);
            } catch (SocketException ignored) {
            }
            int[] offsets = computeSplitOffsets(b, off, len);
            int prev = 0;
            for (int split : offsets) {
                if (split > prev && split < len) {
                    out.write(b, off + prev, split - prev);
                    out.flush();
                    prev = split;
                }
            }
            if (prev < len) {
                out.write(b, off + prev, len - prev);
                out.flush();
            }
        }
    }
}
