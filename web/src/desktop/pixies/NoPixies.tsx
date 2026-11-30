import { DEFAULT_COLOR } from "../../screens/pixies/templates.ts";
import { useShell } from "../shell/context.ts";
import { Button } from "../ui/controls.tsx";
import { PxGlyph } from "./glyphs.tsx";
import { Sprite } from "./Sprite.tsx";
import "./empty.css";

/** New pixie, which opens the New pixie sheet (B171). */
export function NewPixieButton({ size = "regular" }: { size?: "regular" | "large" }) {
  const shell = useShell();
  return (
    <Button
      kind="primary"
      size={size}
      className="px-es-new"
      onClick={() => {
        shell.newPixie();
      }}
    >
      <PxGlyph name="plus" />
      New pixie
    </Button>
  );
}

/** "Create your first pixie", with New pixie (D072, B171). */
export function NoPixies() {
  return (
    <div className="px-none">
      <div className="px-none-box">
        <Sprite mascot="bluebell" color={DEFAULT_COLOR} size={64} />
        <h2>Create your first pixie</h2>
        <p>A pixie is an agent you keep: its own soul, memory and one ongoing chat.</p>
        <NewPixieButton size="large" />
      </div>
    </div>
  );
}
