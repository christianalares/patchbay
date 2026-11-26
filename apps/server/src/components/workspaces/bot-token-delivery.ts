import type { UseQueryResult } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { BotTokenDelivery } from "../../mutations/bots";
import type { QueryOutput } from "../../queries";

type RefetchBot = UseQueryResult<QueryOutput["bots"]["inspect"]>["refetch"];

export function useBotTokenDelivery(refetch: RefetchBot) {
  const pending = useRef<BotTokenDelivery>(undefined);
  const lifecycle = useRef({ active: false, generation: 0 });
  const [revealed, setRevealed] = useState<BotTokenDelivery>();
  const [awaitingReveal, setAwaitingReveal] = useState(false);
  const dismiss = useCallback(() => setRevealed(undefined), []);
  const abandon = useCallback(() => {
    lifecycle.current.generation++;
    pending.current = undefined;
    setAwaitingReveal(false);
    dismiss();
  }, [dismiss]);

  function beginDelivery() {
    const { generation } = lifecycle.current;
    return (delivery: BotTokenDelivery) => {
      if (
        !lifecycle.current.active ||
        lifecycle.current.generation !== generation
      ) {
        return;
      }
      if (document.visibilityState === "hidden") {
        pending.current = delivery;
        setAwaitingReveal(true);
        return;
      }
      pending.current = undefined;
      setAwaitingReveal(false);
      setRevealed(delivery);
    };
  }

  const showPending = useCallback(async () => {
    const tokenId = pending.current?.tokenId;
    if (!tokenId || document.visibilityState !== "visible") {
      return;
    }
    // Workspace roles and the browser session can change while this tab is hidden.
    const result = await refetch({ cancelRefetch: false });
    const delivery = pending.current;
    if (
      document.visibilityState !== "visible" ||
      delivery?.tokenId !== tokenId ||
      !result.isSuccess
    ) {
      return;
    }
    const token = result.data.tokens.find((token) => token.id === tokenId);
    pending.current = undefined;
    setAwaitingReveal(false);
    if (token?.revokedAt === null) {
      setRevealed(delivery);
    }
  }, [refetch]);

  useEffect(() => {
    function visibilityChanged() {
      if (document.visibilityState === "hidden") {
        flushSync(dismiss);
      } else {
        void showPending();
      }
    }
    function activate() {
      lifecycle.current.active = true;
    }
    function freeze() {
      lifecycle.current.active = false;
      flushSync(abandon);
    }
    activate();
    window.addEventListener("pageshow", activate);
    window.addEventListener("pagehide", freeze);
    document.addEventListener("visibilitychange", visibilityChanged);
    return () => {
      lifecycle.current.active = false;
      lifecycle.current.generation++;
      pending.current = undefined;
      window.removeEventListener("pageshow", activate);
      window.removeEventListener("pagehide", freeze);
      document.removeEventListener("visibilitychange", visibilityChanged);
    };
  }, [abandon, dismiss, showPending]);

  return {
    beginDelivery,
    revealed,
    awaitingReveal,
    showPending,
    abandon,
    dismiss,
  };
}
