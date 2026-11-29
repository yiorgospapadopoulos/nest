import { useEffect, useState } from "react";
import type { RecommendedPixie } from "../../api/types.ts";
import { useStore } from "../../store/context.ts";

/** The recommended pixies (B171), loaded while `wanted`; empty until they come. */
export function useRecommendedPixies(wanted = true): RecommendedPixie[] {
  const { actions } = useStore();
  const [offered, setOffered] = useState<RecommendedPixie[]>([]);
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    void actions.recommendedPixies().then((list) => {
      if (live && list !== null) setOffered(list);
    });
    return () => {
      live = false;
    };
  }, [actions, wanted]);
  return offered;
}
