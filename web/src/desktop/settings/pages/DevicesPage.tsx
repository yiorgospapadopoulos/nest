import { useEffect, useState } from "react";
import type { ListedDevice, PairingCode } from "../../../api/types.ts";
import { useActions } from "../../../store/context.ts";
import { Fireflies } from "../../../ui/Fireflies.tsx";
import { useApi } from "../../context.ts";
import { reachable, tailscaleStage } from "../../setup/steps.ts";
import { useShell } from "../../shell/context.ts";
import { Button } from "../../ui/controls.tsx";
import { Alert } from "../../sheets/Alert.tsx";
import { canRevoke, deviceTitle, seenText, shownDevices } from "../parts3/devices.ts";
import { PairingCodeView } from "../parts3/PairingCodeView.tsx";
import { Note, SettingsRow, SettingsSection } from "../rows.tsx";
import "../parts3/parts3.css";

/**
 * The devices paired with this computer's daemon, with Revoke, and pairing a new one with a
 * one-time code, as the Mac's DevicesPage. The Mac's Daemons section is left out: the
 * desktop app talks only to the daemon on this computer.
 */
export function DevicesPage() {
  const actions = useActions();
  const api = useApi();
  const shell = useShell();
  const [devices, setDevices] = useState<ListedDevice[] | null>(null);
  const [asking, setAsking] = useState<ListedDevice | null>(null);
  const [revoking, setRevoking] = useState<string[]>([]);
  const [code, setCode] = useState<PairingCode | null>(null);
  const [creating, setCreating] = useState(false);
  // Pairing asked while the phone cannot reach Nest yet: said before the guide opens (B173).
  const [needsTailscale, setNeedsTailscale] = useState(false);

  useEffect(() => {
    let live = true;
    void actions.devices().then((found) => {
      if (live && found !== null) setDevices(shownDevices(found));
    });
    return () => {
      live = false;
    };
  }, [actions]);

  const createCode = async () => {
    setCreating(true);
    const created = await actions.pairingCode();
    setCreating(false);
    if (created !== null) setCode(created);
  };

  // A code is no use before the phone can reach Nest: until Nest is shared on Tailscale,
  // the guide's Tailscale step is offered instead. Checks that cannot run leave pairing as
  // it was.
  const pair = async () => {
    setCreating(true);
    const checks = await api.setupChecks().catch(() => null);
    const tailscale = checks?.checks.find((check) => check.id === "tailscale");
    if (tailscale !== undefined && !reachable(tailscaleStage(tailscale))) {
      setCreating(false);
      setNeedsTailscale(true);
      return;
    }
    await createCode();
  };

  const revoke = async (device: ListedDevice) => {
    setAsking(null);
    setRevoking((ids) => [...ids, device.id]);
    const done = await actions.revokeDevice(device);
    setRevoking((ids) => ids.filter((id) => id !== device.id));
    if (done) setDevices((list) => list?.filter((d) => d.id !== device.id) ?? null);
  };

  const now = new Date();
  return (
    <SettingsSection title="Paired devices" bare>
      {devices === null ? (
        <Note>Loading</Note>
      ) : (
        <div className="dks-rows dks3-devices">
          {devices.map((device) => (
            <SettingsRow
              key={device.id}
              label={
                <>
                  {deviceTitle(device)}
                  {canRevoke(device) ? null : <small>this one</small>}
                </>
              }
              caption={seenText(device, now)}
            >
              {canRevoke(device) && (
                <Button
                  aria-label={`Revoke ${deviceTitle(device)}`}
                  disabled={revoking.includes(device.id)}
                  onClick={() => {
                    setAsking(device);
                  }}
                >
                  Revoke
                </Button>
              )}
            </SettingsRow>
          ))}
          {code === null && (
            <SettingsRow label="Pair a device">
              {creating && <Fireflies />}
              <Button kind="primary" disabled={creating} onClick={() => void pair()}>
                Show a code
              </Button>
            </SettingsRow>
          )}
        </div>
      )}
      {code !== null && (
        <PairingCodeView
          code={code}
          hint="Open your tailnet address in the phone's browser, then enter this code."
          onNewCode={() => void createCode()}
          onDone={() => {
            setCode(null);
          }}
        />
      )}
      {needsTailscale && (
        <Alert
          title="Set up Tailscale first"
          message="A phone reaches Nest through Tailscale, and that is not ready on this computer yet."
          actions={[
            {
              title: "Set up Tailscale",
              onSelect: () => {
                shell.openGuide("tailscale");
              },
            },
          ]}
          onClose={() => {
            setNeedsTailscale(false);
          }}
        />
      )}
      {asking !== null && (
        <Alert
          title={`Revoke ${deviceTitle(asking)}?`}
          message="It stops working at once and has to be paired again."
          actions={[{ title: "Revoke", kind: "destructive", onSelect: () => void revoke(asking) }]}
          onClose={() => {
            setAsking(null);
          }}
        />
      )}
    </SettingsSection>
  );
}
