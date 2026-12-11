import { useState } from "react";
import { useAction, useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { ConfirmDialog } from "../../../components/ui/ConfirmDialog";
import { InlineFailure } from "../../../components/ui/TaskStatus";
import {
  errorMessage,
  toRecoverableFailure,
  type OperationResult,
  type RecoverableFailure,
} from "../../../lib/operationOutcome";

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.style.visibility = "hidden";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Event-level actions that more than one section offers. Keeping them here
 * means "lock scoring" or "download QR codes" behave the same everywhere.
 */
export function useEventActions(eventId: Id<"events">) {
  const setScoringLock = useMutation(api.events.setScoringLock);
  const updateEventStatus = useMutation(api.events.updateEventStatus);
  const generateQrZip = useAction(api.qrCodes.generateQrCodeZip);

  const [locking, setLocking] = useState(false);
  const [lockFailure, setLockFailure] = useState<RecoverableFailure | null>(null);
  const [confirmUnlock, setConfirmUnlock] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [confirmFinish, setConfirmFinish] = useState(false);
  const [generatingQr, setGeneratingQr] = useState(false);

  const setLock = async (locked: boolean): Promise<OperationResult> => {
    setLocking(true);
    setLockFailure(null);
    try {
      await setScoringLock({
        eventId,
        locked,
        reason: locked ? "Deliberation in progress" : "Reopened for score adjustments",
      });
      toast.success(locked ? "Scoring locked" : "Scoring unlocked");
      return { ok: true };
    } catch (error) {
      const failure = toRecoverableFailure(error, locked ? "lock scoring" : "unlock scoring");
      setLockFailure(failure);
      return { ok: false, failure };
    } finally {
      setLocking(false);
    }
  };

  const finishEvent = async () => {
    setFinishing(true);
    try {
      await updateEventStatus({ eventId, status: "past" });
      setConfirmFinish(false);
      toast.success("Event finished");
    } catch (error) {
      toast.error(errorMessage(error, "Couldn't finish the event. Try again."));
    } finally {
      setFinishing(false);
    }
  };

  const downloadQrCodes = async () => {
    setGeneratingQr(true);
    try {
      const result = await generateQrZip({ eventId });
      if (!result.success || !result.zipBase64) {
        toast.error(result.error || "Couldn't generate QR codes");
        return;
      }
      const binary = atob(result.zipBase64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      downloadBlob(new Blob([bytes], { type: "application/zip" }), result.filename || "qr-codes.zip");
      toast.success("QR codes downloaded");
    } catch (error) {
      console.error("Error downloading QR codes:", error);
      toast.error("Couldn't generate QR codes");
    } finally {
      setGeneratingQr(false);
    }
  };

  const unlockDialog = (
    <ConfirmDialog
      open={confirmUnlock}
      title="Unlock scoring?"
      confirmLabel="Unlock scoring"
      busy={locking}
      onCancel={() => {
        setConfirmUnlock(false);
        setLockFailure(null);
      }}
      onConfirm={() =>
        void setLock(false).then((result) => {
          if (result.ok) setConfirmUnlock(false);
        })
      }
    >
      <p>
        Judges can submit and change scores again until you lock it or the event ends. Rankings may move while it's
        unlocked.
      </p>
      {lockFailure && (
        <InlineFailure
          failure={lockFailure}
          title="Scoring is still locked"
          onRetry={() =>
            void setLock(false).then((result) => {
              if (result.ok) setConfirmUnlock(false);
            })
          }
          busy={locking}
        />
      )}
    </ConfirmDialog>
  );

  const finishDialog = (
    <ConfirmDialog
      open={confirmFinish}
      title="Finish this event now?"
      confirmLabel="Finish event"
      busy={finishing}
      onCancel={() => setConfirmFinish(false)}
      onConfirm={() => void finishEvent()}
    >
      <p>
        Voting and scoring close for everyone right away, and the event's end time changes to now. To reopen it, set a
        later end time in Settings.
      </p>
    </ConfirmDialog>
  );

  return {
    lockScoring: () => setLock(true),
    requestUnlock: () => {
      setLockFailure(null);
      setConfirmUnlock(true);
    },
    locking,
    /** A lock failure outside the unlock dialog, for inline display. */
    lockFailure: confirmUnlock ? null : lockFailure,
    dismissLockFailure: () => setLockFailure(null),
    unlockDialog,
    /** Asks before finishing; the event only ends once the organizer confirms. */
    requestFinish: () => setConfirmFinish(true),
    finishDialog,
    finishing,
    downloadQrCodes,
    generatingQr,
    downloadBlob,
  };
}

export type EventActions = ReturnType<typeof useEventActions>;
