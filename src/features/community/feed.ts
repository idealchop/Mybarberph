"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, useCloud } from "@/lib/cloud";
import { useShopProfile } from "@/lib/shop-profile";
import { useAuthGate } from "@/components/auth/auth-gate-provider";
import { isSamplePost, withSamples } from "./sample-posts";
import { updateCommunityStore, useCommunityStore, useNow, type CommunityPost, type PostAuthor } from "./posts";
import { communityFeedFresh, peekCommunityFeed, rememberCommunityFeed } from "./feed-cache";

export { FEED_REUSE_MS, communityFeedFresh, peekCommunityFeed, rememberCommunityFeed, _resetCommunityFeedCache } from "./feed-cache";

async function dataUrlToUrl(src: string): Promise<string> {
  if (!src.startsWith("data:")) return src;
  const blob = await (await fetch(src)).blob();
  const form = new FormData();
  form.append("file", new File([blob], "photo.jpg", { type: blob.type || "image/jpeg" }));
  const d = await api("/api/shop/photos", { method: "POST", body: form });
  return d.url as string;
}

/** The shared feed. Likes, replies and posts are saved on the server for the signed-in shop. */
export function useCommunityFeed() {
  const { profile } = useShopProfile();
  const cloud = useCloud();
  const me: PostAuthor = useMemo(
    () => ({ name: profile.name, meta: profile.area.split(",").pop()?.trim() || undefined, photoUrl: profile.logoUrl || undefined }),
    [profile.name, profile.area, profile.logoUrl],
  );
  const { requireAuth } = useAuthGate();
  const store = useCommunityStore();
  const now = useNow();
  const [raw, setRaw] = useState<CommunityPost[]>(() => (peekCommunityFeed() as CommunityPost[] | null) ?? []);
  const [loading, setLoading] = useState(() => peekCommunityFeed() === null);
  const [sampleLikes, setSampleLikes] = useState<string[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flash = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2200);
  }, []);

  const reload = useCallback(() => api("/api/community")
    .then((d) => {
      rememberCommunityFeed(d.posts as CommunityPost[], cloud.shopId);
      setRaw((peekCommunityFeed() as CommunityPost[] | null) ?? []);
    })
    .catch(() => undefined)
    .finally(() => setLoading(false)), [cloud.shopId]);

  useEffect(() => {
    if (communityFeedFresh(cloud.shopId)) return;
    void reload();
  }, [reload, cloud.shopId]);

  const op = useCallback(async (body: Record<string, unknown>, done?: string) => {
    try {
      await api("/api/community", { method: "POST", body: JSON.stringify(body) });
      if (done) flash(done);
      await reload();
      return true;
    } catch (e) {
      flash((e as Error).message);
      return false;
    }
  }, [flash, reload]);

  const posts = useMemo(() => {
    const hidden = new Set(store.hidden);
    return (loading ? [] : withSamples(raw)).map((p) => (sampleLikes.includes(p.id) ? { ...p, liked: true, likes: p.likes + 1 } : p)).filter((p) => !hidden.has(p.id));
  }, [raw, store, sampleLikes, loading]);
  const sampleOnly = (id: string) => {
    if (!isSamplePost(id)) return false;
    flash("Halimbawang post lamang ito");
    return true;
  };

  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  const share = async (p: CommunityPost) => {
    const url = `${window.location.origin}/moments#${p.id}`;
    const text = p.body ? `${p.author.name}: ${p.body.slice(0, 140)}` : `Post by ${p.author.name}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: "Barbers.ph Moments", text, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      flash("Link copied");
    } catch {
      /* share sheet dismissed */
    }
  };

  const likeNow = (id: string) => {
    if (isSamplePost(id)) { setSampleLikes((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id])); return; }
    setRaw((cur) => cur.map((p) => (p.id === id ? { ...p, liked: !p.liked, likes: p.likes + (p.liked ? -1 : 1) } : p)));
    void op({ op: "like", id });
  };
  const repostNow = (p: CommunityPost) => {
    if (sampleOnly(p.id)) return;
    void op({ op: "repost", id: p.id }, p.reposted ? undefined : "Reposted");
  };
  const replyNow = (p: CommunityPost, body: string) => {
    if (sampleOnly(p.id)) return;
    void op({ op: "reply", id: p.id, body });
  };

  return {
    me,
    now,
    posts,
    loading,
    toast,
    following: store.following,
    post(body: string, images: string[]) {
      void (async () => {
        try {
          const urls = await Promise.all(images.map(dataUrlToUrl));
          await op({ op: "post", body, images: urls }, "Posted");
        } catch (e) {
          flash((e as Error).message);
        }
      })();
      return true;
    },
    like(id: string) { requireAuth(() => likeNow(id)); },
    repost(p: CommunityPost) { requireAuth(() => repostNow(p)); },
    share,
    reply(p: CommunityPost, body: string) { requireAuth(() => replyNow(p, body)); },
    remove(p: CommunityPost) {
      if (sampleOnly(p.id)) return;
      void op({ op: "delete", id: p.id }, "Post deleted");
    },
    hide(id: string) {
      updateCommunityStore((st) => ({ ...st, hidden: [...st.hidden, id] }));
      flash("Post hidden");
    },
    copy(p: CommunityPost) {
      void navigator.clipboard?.writeText(p.body).then(() => flash("Copied"), () => undefined);
    },
    toggleFollow(handle: string) {
      const on = store.following.includes(handle);
      updateCommunityStore((st) => ({ ...st, following: toggle(st.following, handle) }));
      if (!on) flash("Following");
    },
  };
}
