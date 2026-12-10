import type { Pixie } from "../../api/types.ts";
import { ActivityPage } from "./ActivityPage.tsx";
import { FilePage } from "./FilePage.tsx";
import { HabitEditor, HabitHistory, HabitsPage } from "./HabitsPage.tsx";
import { MemoryPage } from "./MemoryPage.tsx";
import { backOf, DETAILS, type PixiePage } from "./panel.ts";
import { PixieDetails } from "./PixieDetails.tsx";

/** The page the details panel shows (PixieDetailsPanel.tsx). */
export function PixiePages({
  pixie,
  page,
  open,
}: {
  pixie: Pixie;
  page: PixiePage;
  open: (page: PixiePage) => void;
}) {
  switch (page.page) {
    case "details":
      return <PixieDetails pixie={pixie} open={open} />;
    case "soul":
    case "note": {
      const back = backOf(page) ?? { page: DETAILS, label: "Details" };
      return (
        <FilePage
          pixie={pixie}
          name={page.page === "soul" ? "soul" : `notes/${page.note}`}
          title={page.page === "soul" ? "Soul" : page.note}
          back={back.label}
          close={() => {
            open(back.page);
          }}
        />
      );
    }
    case "memory":
      return <MemoryPage pixie={pixie} open={open} />;
    case "activity":
      return <ActivityPage pixie={pixie} open={open} />;
    case "habits":
      return <HabitsPage pixie={pixie} open={open} />;
    case "habit":
      return <HabitEditor pixie={pixie} habitId={page.habit} open={open} />;
    case "history":
      return <HabitHistory pixie={pixie} habitId={page.habit} open={open} />;
  }
}
