package okhttp3;

import java.io.Closeable;
import java.io.InputStream;

public abstract class ResponseBody implements Closeable {
    public final InputStream byteStream() { return null; }
    @Override public void close() {}
}
