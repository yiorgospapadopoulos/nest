import { describe, expect, it } from "vitest";
import type { BranchMap } from "../../api/types.ts";
import { fakeApi } from "../../test/fakeApi.ts";
import { loadBranchMap, reloadBranchMap } from "./branchMaps.ts";

describe("reading a branch map", () => {
  it("shares a read under way, and follows it with one more after a change", async () => {
    const api = fakeApi();
    const waiting: ((map: BranchMap) => void)[] = [];
    api.branchMap.mockImplementation(
      () =>
        new Promise((_, reject) => {
          waiting.push(() => {
            reject(new Error("only the calls count here"));
          });
        }),
    );
    const answer = () => {
      waiting.shift()?.({} as BranchMap);
    };

    // The sidebar, a pane's header and an open map, all at once.
    const shown = [1, 2, 3].map(() => loadBranchMap(api, "todo-ui"));
    expect(api.branchMap).toHaveBeenCalledTimes(1);
    // The branches change twice before the answer, which may not have them.
    const changed = [reloadBranchMap(api, "todo-ui"), reloadBranchMap(api, "todo-ui")];
    expect(api.branchMap).toHaveBeenCalledTimes(1);
    answer();
    await Promise.all(shown);
    expect(api.branchMap).toHaveBeenCalledTimes(2);
    answer();
    await Promise.all(changed);

    void loadBranchMap(api, "todo-ui");
    expect(api.branchMap).toHaveBeenCalledTimes(3);
  });
});
