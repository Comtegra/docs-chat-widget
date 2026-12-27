// Panel idzie za odpowiedzią, dopóki czytelnik sam nie przewinie w górę. Przewijamy, gdy zmieni się wysokość
// wątku albo jego okna (ResizeObserver), a nie stan: markdown jest odroczony (useDeferredValue), więc na wolnym
// komputerze tekst trafia do DOM później niż stan i panel zostawał nad końcem odpowiedzi.
import { useCallback, useEffect, useRef } from "react";

import { followsBottom } from "./lib/followBottom.mjs";

/**
 * @param {{ turnCount: number, visible: boolean, loading: boolean }} options  `visible` — wątek rozmowy jest w DOM
 */
export default function useFollowBottom({ turnCount, visible, loading }) {
  const bodyRef = useRef(null);
  const threadRef = useRef(null);
  const followingRef = useRef(true);
  const topRef = useRef(0);

  const setFollowing = useCallback((following) => {
    followingRef.current = following;
    // przeglądarka sama przesuwa widok, gdy zmieni się treść nad nim (np. zwinie się ślad pracy); na dole
    // wyglądałoby to jak ruch czytelnika w górę, a wyżej ma działać, bo pilnuje czytanego miejsca
    if (bodyRef.current) bodyRef.current.style.overflowAnchor = following ? "none" : "";
  }, []);
  const scrollToEnd = useCallback(() => {
    const node = bodyRef.current;
    if (!node || !followingRef.current) return;
    node.scrollTop = node.scrollHeight;
    topRef.current = node.scrollTop;
  }, []);

  // nowa tura zawsze przewija do dołu
  useEffect(() => {
    setFollowing(true);
    scrollToEnd();
  }, [turnCount, setFollowing, scrollToEnd]);

  useEffect(() => {
    if (!visible || !bodyRef.current || !threadRef.current || typeof ResizeObserver === "undefined") return undefined;
    setFollowing(followingRef.current);
    topRef.current = bodyRef.current.scrollTop;
    const observer = new ResizeObserver(scrollToEnd);
    observer.observe(threadRef.current);
    observer.observe(bodyRef.current);
    return () => observer.disconnect();
  }, [visible, setFollowing, scrollToEnd]);

  const onScroll = useCallback((event) => {
    const node = event.currentTarget;
    setFollowing(followsBottom(followingRef.current, topRef.current, node));
    topRef.current = node.scrollTop;
  }, [setFollowing]);

  // po końcu odpowiedzi wysokość zmienia już tylko czytelnik (rozwija ślad pracy, zawija kod): kliknięty przycisk
  // ma zostać na miejscu. W trakcie odpowiedzi klik nie przerywa podążania, a nowe pytanie je przywraca
  const onClick = () => {
    if (!loading) setFollowing(false);
  };

  return { bodyRef, threadRef, onScroll, onClick };
}
