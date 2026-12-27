"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";

/** Shows what the others add: loads the page's data again every few seconds while someone is looking. */
export function KeepFresh() {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) router.refresh(); }, 5000);
    return () => clearInterval(timer);
  }, [router]);
  return null;
}

export function AddToGroup({ code, dishId, name }: { code: string; dishId: string; name: string }) {
  const router = useRouter();
  const [state, setState] = useState<{ busy?: boolean; problem?: string }>({});
  async function add() {
    setState({ busy: true });
    try {
      await api(`/api/group/${encodeURIComponent(code)}`, "POST", { dish_id: dishId });
      setState({});
    } catch (error) { setState({ problem: (error as Error).message }); }
    router.refresh();
  }
  return (
    <>
      <button disabled={state.busy} onClick={add} aria-label={`Add ${name} to the group order`}>Add</button>
      {state.problem && <span className="row-problem" role="alert">{state.problem}</span>}
    </>
  );
}
