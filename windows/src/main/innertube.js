/**
 * InnerTube engine backed by youtubei.js v18.3+.
 * Fixes HTTP 400 caused by legacy v13 + generate_session_locally,
 * adds signed-out curated Home feed + Shorts shelf, and cleanly parses
 * GridShelfView / ShortsLockupView / Video / CompactVideo / LockupView nodes.
 */

let InnertubeClass = null;

class YouTubeEngine {
  constructor(store) {
    this.store = store;
    this.yt = null;
    this.signedIn = false;
    this.account = null;
    this._initPromise = null;
  }

  async ensureReady() {
    if (this.yt) return this.yt;
    if (this._initPromise) return this._initPromise;
    this._initPromise = (async () => {
      const mod = await import('youtubei.js');
      InnertubeClass = mod.Innertube;
      if (mod.Log?.setLevel && mod.Log?.Level) {
        mod.Log.setLevel(mod.Log.Level.NONE);
      }
      this.yt = await InnertubeClass.create({
        retrieve_player: false
      });

      this.yt.session.on('update-credentials', ({ credentials }) => {
        this.store.saveSession({ credentials, account: this.account });
      });

      const saved = this.store.loadSession();
      if (saved?.credentials) {
        try {
          await this.yt.session.signIn(saved.credentials);
          this.signedIn = true;
          this.account = saved.account || await this._fetchAccountInfo();
        } catch {
          this.signedIn = false;
        }
      }
      return this.yt;
    })();
    return this._initPromise;
  }

  async _fetchAccountInfo() {
    try {
      const info = await this.yt.account.getInfo();
      const first = info?.contents?.contents?.[0]?.account_item_section_renderer?.contents?.[0]
        || info?.account_info;
      return {
        name: first?.account_name?.text || first?.name?.text || 'Google Account',
        handle: first?.channel_handle?.text || '',
        email: first?.account_byline?.text || '',
        avatar: first?.account_photo?.thumbnails?.at(-1)?.url || ''
      };
    } catch {
      return { name: 'Google Account', handle: '', email: '', avatar: '' };
    }
  }

  async getAuthState() {
    await this.ensureReady();
    return {
      signedIn: this.signedIn,
      account: this.account
    };
  }

  startTvSignIn(onEvent) {
    return new Promise(async (resolve) => {
      try {
        await this.ensureReady();
        const pendingAuth = (data) => {
          onEvent({
            state: 'code',
            verificationUrl: data.verification_url || 'https://www.google.com/device',
            userCode: data.user_code
          });
        };
        this.yt.session.removeAllListeners('auth-pending');
        this.yt.session.removeAllListeners('auth');
        this.yt.session.once('auth-pending', pendingAuth);
        this.yt.session.once('auth', async ({ credentials }) => {
          this.signedIn = true;
          this.account = await this._fetchAccountInfo();
          this.store.saveSession({ credentials, account: this.account });
          onEvent({ state: 'signed_in', account: this.account });
          resolve({ ok: true, account: this.account });
        });
        this.yt.session.once('auth-error', (err) => {
          onEvent({ state: 'error', message: err?.message || 'Sign-in failed' });
          resolve({ ok: false, error: err?.message || 'Sign-in failed' });
        });
        await this.yt.session.signIn();
      } catch (err) {
        onEvent({ state: 'error', message: err?.message || 'Could not start sign-in' });
        resolve({ ok: false, error: err?.message || 'Could not start sign-in' });
      }
    });
  }

  async signOut() {
    await this.ensureReady();
    try {
      await this.yt.session.signOut();
    } catch {}
    this.store.clearSession();
    this.signedIn = false;
    this.account = null;
    return { ok: true };
  }

  _mapThumbnail(thumbs) {
    if (!Array.isArray(thumbs) || !thumbs.length) return '';
    return thumbs[thumbs.length - 1]?.url || thumbs[0]?.url || '';
  }

  _textOf(val) {
    if (!val) return '';
    if (typeof val === 'string') return val;
    if (typeof val.text === 'string') return val.text;
    if (typeof val.content === 'string') return val.content;
    if (typeof val.toString === 'function') {
      const s = val.toString();
      if (s && s !== '[object Object]') return s;
    }
    return '';
  }

  _mapVideoNode(node, isShortHint = false) {
    if (!node) return null;
    const id = node.id
      || node.video_id
      || node.content_id
      || node.endpoint?.payload?.videoId
      || node.on_tap?.payload?.videoId
      || (typeof node.entity_id === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(node.entity_id) ? node.entity_id : '')
      || '';
    if (!id || typeof id !== 'string' || !/^[a-zA-Z0-9_-]{11}$/.test(id)) return null;

    const title = this._textOf(node.title)
      || this._textOf(node.overlay_metadata?.primary_text)
      || this._textOf(node.metadata?.title);
    if (!title) return null;

    const author = this._textOf(node.author?.name)
      || this._textOf(node.short_byline)
      || this._textOf(node.owner_text)
      || this._textOf(node.metadata?.metadata?.metadata_rows?.[0]?.metadata_parts?.[0]?.text);

    const authorId = node.author?.id
      || node.author?.endpoint?.payload?.browseId
      || '';

    const avatar = this._mapThumbnail(node.author?.thumbnails)
      || this._mapThumbnail(node.metadata?.image?.avatar?.image?.sources);

    const thumb = this._mapThumbnail(node.thumbnails)
      || this._mapThumbnail(node.thumbnail)
      || this._mapThumbnail(node.content_image?.image)
      || this._mapThumbnail(node.content_image?.primary_thumbnail?.image)
      || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

    const duration = this._textOf(node.duration) || this._textOf(node.length_text);
    const views = this._textOf(node.short_view_count)
      || this._textOf(node.view_count)
      || this._textOf(node.overlay_metadata?.secondary_text)
      || this._textOf(node.metadata?.metadata?.metadata_rows?.[1]?.metadata_parts?.[0]?.text);
    const published = this._textOf(node.published)
      || this._textOf(node.metadata?.metadata?.metadata_rows?.[1]?.metadata_parts?.[1]?.text);

    const isShort = isShortHint
      || Boolean(node.is_short)
      || node.type === 'ShortsLockupView'
      || node.type === 'ReelItem'
      || /\/shorts\//.test(node.endpoint?.metadata?.url || '')
      || /\/shorts\//.test(node.on_tap?.metadata?.url || '');
    const isLive = Boolean(node.is_live) || /\blive\b/i.test(duration);

    return {
      id,
      title,
      author,
      authorId,
      avatar,
      thumbnail: thumb,
      duration,
      views,
      published,
      isShort,
      isLive
    };
  }

  _extractItemsFromFeed(feed, includeShorts = true) {
    const videos = [];
    const shorts = [];
    const seen = new Set();

    const pushNode = (node, shortHint = false) => {
      const mapped = this._mapVideoNode(node, shortHint);
      if (!mapped || seen.has(mapped.id)) return;
      seen.add(mapped.id);
      if (mapped.isShort) {
        if (includeShorts) shorts.push(mapped);
      } else {
        videos.push(mapped);
      }
    };

    const walk = (arr, shortHint = false) => {
      if (!Array.isArray(arr)) return;
      for (const item of arr) {
        if (!item) continue;
        const t = item.type || '';
        if (t === 'ReelShelf' || t === 'GridShelfView') {
          const items = item.items || item.contents || item.content?.items || [];
          walk(items, true);
          continue;
        }
        if (t === 'Shelf' || t === 'RichShelf' || t === 'HorizontalList' || t === 'ItemSection') {
          const items = item.content?.items || item.items || item.contents || [];
          walk(items, shortHint);
          continue;
        }
        if (t === 'RichItem' && item.content) {
          walk([item.content], shortHint);
          continue;
        }
        if (t === 'ShortsLockupView' || t === 'ReelItem') {
          pushNode(item, true);
          continue;
        }
        if (t === 'Video' || t === 'CompactVideo' || t === 'GridVideo' || t === 'PlaylistVideo' || t === 'LockupView') {
          pushNode(item, shortHint);
          continue;
        }
        if (Array.isArray(item.contents)) walk(item.contents, shortHint);
        else if (Array.isArray(item.items)) walk(item.items, shortHint);
      }
    };

    if (Array.isArray(feed?.videos)) walk(feed.videos);
    if (Array.isArray(feed?.results)) walk(feed.results);
    if (Array.isArray(feed?.contents)) walk(feed.contents);
    if (Array.isArray(feed?.items)) walk(feed.items);

    return { videos, shorts };
  }

  async getHomeFeed(musicMode = false) {
    await this.ensureReady();
    if (musicMode) {
      const [musicRes, mixRes] = await Promise.all([
        this.yt.search('official music video 2026', { type: 'video' }).catch(() => null),
        this.yt.search('top music mix playlist 2026', { type: 'video' }).catch(() => null)
      ]);
      const videos = musicRes ? this._extractItemsFromFeed(musicRes, false).videos : [];
      const mixVideos = mixRes ? this._extractItemsFromFeed(mixRes, false).videos : [];
      const combined = [];
      const seen = new Set();
      let mi = 0;
      for (let i = 0; i < videos.length; i++) {
        if (!seen.has(videos[i].id)) {
          seen.add(videos[i].id);
          combined.push({ ...videos[i], isMusic: true });
        }
        if ((i + 1) % 3 === 0 && mi < mixVideos.length) {
          const mv = mixVideos[mi++];
          if (!seen.has(mv.id)) {
            seen.add(mv.id);
            combined.push({ ...mv, isMusic: true, isMix: true });
          }
        }
      }
      return { ok: combined.length > 0, videos: combined, shorts: [] };
    }

    if (this.signedIn) {
      try {
        const feed = await this.yt.getHomeFeed();
        const extracted = this._extractItemsFromFeed(feed, true);
        if (extracted.videos.length >= 6) {
          return { ok: true, ...extracted };
        }
      } catch {}
    }

    // Signed-out / empty home fallback: parallel curated searches + real Shorts shelf
    const [r1, r2, r3, sh] = await Promise.all([
      this.yt.search('new popular videos 2026', { type: 'video' }).catch(() => null),
      this.yt.search('tech science documentary', { type: 'video' }).catch(() => null),
      this.yt.search('gaming highlights 2026', { type: 'video' }).catch(() => null),
      this.yt.search('viral trending #shorts', { type: 'video' }).catch(() => null)
    ]);

    const seenV = new Set();
    const videos = [];
    const seenS = new Set();
    const shorts = [];

    const mergeVideos = (res) => {
      if (!res) return;
      const ex = this._extractItemsFromFeed(res, true);
      for (const v of ex.videos) {
        if (!seenV.has(v.id)) {
          seenV.add(v.id);
          videos.push(v);
        }
      }
      for (const s of ex.shorts) {
        if (!seenS.has(s.id)) {
          seenS.add(s.id);
          shorts.push(s);
        }
      }
    };

    mergeVideos(r1);
    mergeVideos(r2);
    mergeVideos(r3);

    if (sh) {
      const shEx = this._extractItemsFromFeed(sh, true);
      for (const s of [...shEx.shorts, ...shEx.videos].slice(0, 14)) {
        if (!seenS.has(s.id)) {
          seenS.add(s.id);
          shorts.push({ ...s, isShort: true });
        }
      }
    }

    // Interleave results across the 3 buckets so Home looks diverse and fresh
    const interleaved = [];
    const half = Math.ceil(videos.length / 3);
    for (let i = 0; i < half; i++) {
      for (let b = 0; b < 3; b++) {
        const idx = i + b * half;
        if (idx < videos.length) interleaved.push(videos[idx]);
      }
    }

    return {
      ok: interleaved.length > 0 || shorts.length > 0,
      videos: interleaved,
      shorts: shorts.slice(0, 12)
    };
  }

  async getSubscriptionsFeed() {
    await this.ensureReady();
    if (!this.signedIn) {
      return { ok: true, signedIn: false, videos: [], channels: [] };
    }
    try {
      const feed = await this.yt.getSubscriptionsFeed();
      const { videos } = this._extractItemsFromFeed(feed, false);
      let channels = [];
      try {
        const chFeed = await this.yt.getChannelsFeed();
        channels = (chFeed?.channels || []).map((c) => ({
          id: c.id || '',
          name: this._textOf(c.title) || c.name || '',
          avatar: this._mapThumbnail(c.thumbnails)
        })).filter((c) => c.id);
      } catch {}
      return { ok: true, signedIn: true, videos, channels };
    } catch (err) {
      return { ok: false, error: err.message, videos: [], channels: [] };
    }
  }

  async getShortsFeed(musicMode = false, query = '') {
    await this.ensureReady();
    const q = query
      ? `${query} #shorts`
      : musicMode
        ? 'music artist official #shorts'
        : 'trending viral #shorts';
    try {
      const res = await this.yt.search(q, { type: 'video' });
      const { videos, shorts } = this._extractItemsFromFeed(res, true);
      const list = [...shorts, ...videos].slice(0, 25).map((v) => ({ ...v, isShort: true }));
      return { ok: true, shorts: list };
    } catch (err) {
      return { ok: false, error: err.message, shorts: [] };
    }
  }

  async getExploreFeed(category = 'trending') {
    await this.ensureReady();
    const queryMap = {
      trending: 'popular trending videos today',
      music: 'top music videos 2026',
      gaming: 'gaming highlights gameplay',
      news: 'world news today',
      sports: 'sports highlights today',
      live: 'live stream now',
      kids: 'family friendly science kids animation',
      podcasts: 'podcast episode interview'
    };
    const q = queryMap[category] || category;
    try {
      const res = await this.yt.search(q, { type: 'video' });
      return { ok: true, ...this._extractItemsFromFeed(res, true) };
    } catch (err) {
      return { ok: false, error: err.message, videos: [], shorts: [] };
    }
  }

  async search(query) {
    await this.ensureReady();
    if (!query?.trim()) return { ok: true, videos: [], shorts: [] };
    try {
      const res = await this.yt.search(query.trim());
      return { ok: true, ...this._extractItemsFromFeed(res, true) };
    } catch (err) {
      return { ok: false, error: err.message, videos: [], shorts: [] };
    }
  }

  async getVideoInfo(videoId) {
    await this.ensureReady();
    try {
      const info = await this.yt.getInfo(videoId);
      const basic = info.basic_info || {};
      const watchNext = (info.watch_next_feed || [])
        .map((n) => this._mapVideoNode(n, false))
        .filter(Boolean)
        .slice(0, 24);

      const sd = info.streaming_data || {};
      const formats = [...(sd.formats || []), ...(sd.adaptive_formats || [])];
      const videoFormats = formats
        .filter((f) => f.has_video && f.quality_label)
        .map((f) => ({
          itag: f.itag,
          quality: f.quality_label,
          mimeType: f.mime_type || '',
          bitrate: f.bitrate || 0,
          contentLength: f.content_length ? Number(f.content_length) : 0,
          hasAudio: Boolean(f.has_audio)
        }));

      const audioFormats = formats
        .filter((f) => f.has_audio && !f.has_video)
        .map((f) => ({
          itag: f.itag,
          bitrate: f.bitrate || 0,
          mimeType: f.mime_type || '',
          contentLength: f.content_length ? Number(f.content_length) : 0
        }));

      const captionTracks = (info.captions?.caption_tracks || []).map((t) => ({
        lang: t.language_code || 'en',
        name: this._textOf(t.name) || t.language_code || 'Subtitles',
        baseUrl: t.base_url || ''
      })).filter((t) => t.baseUrl);

      const qMap = new Map();
      for (const vf of videoFormats) {
        const prev = qMap.get(vf.quality);
        if (!prev || vf.bitrate > prev.bitrate) qMap.set(vf.quality, vf);
      }
      const qualities = [...qMap.values()].sort((a, b) => (parseInt(b.quality, 10) || 0) - (parseInt(a.quality, 10) || 0));

      return {
        ok: true,
        id: basic.id || videoId,
        title: basic.title || '',
        author: basic.author || '',
        authorId: basic.channel_id || '',
        description: basic.short_description || '',
        duration: basic.duration || 0,
        viewCount: basic.view_count || 0,
        likeCount: basic.like_count || 0,
        thumbnail: this._mapThumbnail(basic.thumbnail) || `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`,
        related: watchNext,
        qualities,
        audioFormats,
        captionTracks
      };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  async getComments(videoId) {
    await this.ensureReady();
    try {
      const comments = await this.yt.getComments(videoId);
      const rawList = comments?.contents || [];
      const list = rawList.slice(0, 40).map((thread) => {
        const c = thread.comment || thread;
        return {
          id: c.comment_id || '',
          author: this._textOf(c.author?.name) || 'User',
          avatar: this._mapThumbnail(c.author?.thumbnails),
          text: this._textOf(c.content),
          published: this._textOf(c.published),
          likes: this._textOf(c.vote_count) || String(c.like_count ?? '0'),
          replyCount: thread.replies?.contents?.length || 0
        };
      }).filter((c) => c.text);
      return { ok: true, comments: list };
    } catch (err) {
      return { ok: false, comments: [], error: err.message };
    }
  }

  async getChannel(channelId) {
    await this.ensureReady();
    try {
      const ch = await this.yt.getChannel(channelId);
      const meta = ch.metadata || {};
      const header = ch.header || {};
      const videos = [];
      const shorts = [];
      const live = [];
      const playlists = [];

      const safeLoad = async (fn, target, shortHint = false) => {
        try {
          const tab = await fn();
          const ex = this._extractItemsFromFeed(tab, true);
          if (shortHint) {
            target.push(...ex.shorts, ...ex.videos.map((v) => ({ ...v, isShort: true })));
          } else {
            target.push(...ex.videos);
          }
        } catch {}
      };

      await Promise.all([
        safeLoad(() => ch.getVideos(), videos, false),
        safeLoad(() => ch.getShorts(), shorts, true),
        safeLoad(() => ch.getLiveStreams(), live, false),
        (async () => {
          try {
            const pTab = await ch.getPlaylists();
            for (const p of (pTab?.playlists || [])) {
              playlists.push({
                id: p.id || '',
                title: this._textOf(p.title),
                count: this._textOf(p.video_count),
                thumbnail: this._mapThumbnail(p.thumbnails)
              });
            }
          } catch {}
        })()
      ]);

      return {
        ok: true,
        id: channelId,
        name: meta.title || this._textOf(header.author?.name) || 'Channel',
        description: meta.description || '',
        avatar: this._mapThumbnail(meta.avatar || header.author?.thumbnails),
        banner: this._mapThumbnail(header.banner),
        subscribers: this._textOf(header.subscribers),
        tabs: {
          videos,
          shorts,
          forYou: videos.slice(0, 8),
          live,
          playlists
        }
      };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }
}

module.exports = { YouTubeEngine };
