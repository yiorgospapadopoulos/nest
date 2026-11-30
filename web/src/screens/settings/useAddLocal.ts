import { useCallback, useEffect, useState } from "react";
import type { CheckResult, FoundModel, FoundModels, LocalServer } from "../../api/types.ts";
import { useStore } from "../../store/context.ts";
import { checkedLine } from "./accountText.ts";
import { matches, modelKey, picked, withAll, withoutAll, type AddTab } from "./addLocal.ts";

/**
 * The Add local model sheet's state (B106, B174), shared by the desktop sheet and the phone's:
 * what Find found, the address checked, the search and what is chosen. Opened on a saved
 * server's `address`, it starts on Enter address with that server checked.
 */
export function useAddLocal(onClose: () => void, address: string | null = null) {
  const { state, actions } = useStore();
  const [tab, setTab] = useState<AddTab>(address === null ? "find" : "address");
  const [found, setFound] = useState<FoundModels | null>(null);
  // It looks as soon as it opens.
  const [finding, setFinding] = useState(true);
  const [typed, setTyped] = useState(address ?? "");
  const [key, setKey] = useState("");
  const [check, setCheck] = useState<{ result: CheckResult; address: string } | null>(null);
  // A sheet opened on a saved server checks it at once.
  const [checking, setChecking] = useState(address !== null);
  const [adding, setAdding] = useState(false);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [query, setQuery] = useState("");

  const show = useCallback((result: FoundModels | null) => {
    setFinding(false);
    if (result !== null) setFound(result);
  }, []);
  const showCheck = useCallback((wanted: string, result: CheckResult | null) => {
    setChecking(false);
    if (result !== null) setCheck({ result, address: wanted });
  }, []);
  useEffect(() => {
    void actions.findLocalModels().then(show);
    if (address === null) return;
    void actions.checkLocalServer(address, null).then((result) => {
      showCheck(address, result);
    });
  }, [actions, show, showCheck, address]);

  const find = () => {
    setFinding(true);
    return actions.findLocalModels().then(show);
  };
  const typedKey = key.trim() === "" ? null : key.trim();
  const checkAddress = (where: string, withKey: string | null) => {
    const wanted = where.trim();
    if (wanted === "" || checking) return;
    setChecking(true);
    void actions.checkLocalServer(wanted, withKey).then((result) => {
      showCheck(wanted, result);
    });
  };

  const onAddress = tab === "address";
  const checked = check?.result.ok === true ? check.result : null;
  const choices = onAddress ? (checked?.models ?? []) : (found?.running ?? []);
  const others = onAddress ? (checked?.others ?? []) : (found?.others ?? []);
  const shown = choices.filter((model) => matches(model, query));
  const toAdd = picked(chosen, choices);
  const saved = state.local.list?.servers ?? [];
  const checkedAddress = check?.result.server?.address ?? typed.trim();

  return {
    tab,
    chooseTab: (next: AddTab) => {
      setTab(next);
      setQuery("");
    },
    found,
    finding,
    find,
    address: typed,
    setAddress: setTyped,
    key,
    setKey,
    // The saved server at the address has a key, which Check and Add use when none is typed.
    keySaved: saved.some((server) => server.has_key && server.address === checkedAddress),
    checking,
    check: () => {
      checkAddress(typed, typedKey);
    },
    /** A saved server's models, from the Find tab: its address, checked with its own key. */
    showSaved: (server: LocalServer) => {
      setTab("address");
      setQuery("");
      setTyped(server.address);
      setKey("");
      checkAddress(server.address, null);
    },
    line: check === null ? null : checkedLine(check.result, check.address),
    // Everything the list holds, for the search field's count.
    total: choices.length + others.length,
    shown,
    shownOthers: others.filter((model) => matches(model, query)),
    // On Find the rows name their server, as several may run.
    withServer: !onAddress,
    query,
    setQuery,
    chosen,
    toggle: (model: FoundModel) => {
      if (model.added) return;
      setChosen((before) => {
        const next = new Set(before);
        if (!next.delete(modelKey(model))) next.add(modelKey(model));
        return next;
      });
    },
    all: () => {
      setChosen((before) => withAll(before, shown));
    },
    none: () => {
      setChosen((before) => withoutAll(before, shown));
    },
    toAdd,
    adding,
    add: () => {
      if (toAdd.length === 0 || adding) return;
      setAdding(true);
      void actions.addLocalModels(toAdd, onAddress ? typedKey : null).then((done) => {
        setAdding(false);
        if (done) onClose();
      });
    },
  };
}

export type AddLocal = ReturnType<typeof useAddLocal>;
