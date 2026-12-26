package okhttp3;

import java.util.concurrent.TimeUnit;
import javax.net.SocketFactory;

public class OkHttpClient {
    public Call newCall(Request request) {
        throw new UnsupportedOperationException();
    }

    public static final class Builder {
        public SocketFactory socketFactory;

        public Builder() {}

        public Builder dns(Dns dns) { return this; }
        public Builder connectTimeout(long timeout, TimeUnit unit) { return this; }
        public Builder readTimeout(long timeout, TimeUnit unit) { return this; }
        public Builder writeTimeout(long timeout, TimeUnit unit) { return this; }
        public Builder callTimeout(long timeout, TimeUnit unit) { return this; }
        public OkHttpClient build() { return null; }
    }
}
