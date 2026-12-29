"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import { useSession } from "next-auth/react";

export function ContextGraphFrame() {
  const { data: session, status } = useSession();
  const frameRef = useRef<HTMLIFrameElement>(null);
  const contextServiceUrl = process.env.NEXT_PUBLIC_CONTEXT_ENGINEERING_URL;
  const parsedContextUrl = useMemo(() => {
    if (!contextServiceUrl) return null;

    try {
      const url = new URL(contextServiceUrl);
      if (
        (url.protocol !== "http:" && url.protocol !== "https:") ||
        url.username ||
        url.password ||
        url.search ||
        url.hash
      ) {
        return null;
      }
      return {
        origin: url.origin,
        baseUrl: url.toString().replace(/\/+$/, ""),
      };
    } catch {
      return null;
    }
  }, [contextServiceUrl]);

  const sendAuthToken = useCallback(() => {
    if (!session?.accessToken || !parsedContextUrl) return;

    frameRef.current?.contentWindow?.postMessage(
      { type: "wealthwise-context-graph-auth", token: session.accessToken },
      parsedContextUrl.origin
    );
  }, [parsedContextUrl, session?.accessToken]);

  useEffect(() => {
    sendAuthToken();
  }, [sendAuthToken]);

  if (status === "loading") {
    return <p className="text-sm text-muted-foreground">Loading your session…</p>;
  }

  if (status !== "authenticated" || !session?.accessToken) {
    return (
      <p className="text-sm text-destructive" role="alert">
        Sign in to view your financial knowledge graph.
      </p>
    );
  }

  if (!parsedContextUrl) {
    return (
      <p className="text-sm text-destructive" role="alert">
        The Context Engineering service URL is not configured correctly.
      </p>
    );
  }

  const frameUrl = `${parsedContextUrl.baseUrl}/ui`;

  return (
    <iframe
      ref={frameRef}
      src={frameUrl}
      title="WealthWise Knowledge Graph"
      onLoad={sendAuthToken}
      referrerPolicy="strict-origin"
      sandbox="allow-scripts allow-same-origin"
      className="h-[calc(100vh-12rem)] min-h-[480px] w-full rounded-lg border border-border bg-background"
    />
  );
}
