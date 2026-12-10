import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";

import { formatDateTimeInput, pad2, parseDateTimeInput } from "../../../lib/dateTimeInput";
import { Icon } from "./Icon";

type DateTimePickerProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  stepMinutes?: number;
  disabled?: boolean;
};

const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const HOUR_OPTIONS = Array.from({ length: 24 }, (_, hour) => hour);
/** Space between the button and the panel, and kept clear at the window edge. */
const PANEL_GAP = 6;
const PANEL_MARGIN = 16;

function roundToStep(date: Date, stepMinutes: number) {
  const rounded = new Date(date);
  rounded.setSeconds(0, 0);
  const remainder = rounded.getMinutes() % stepMinutes;
  if (remainder !== 0) rounded.setMinutes(rounded.getMinutes() + (stepMinutes - remainder));
  return rounded;
}

function getMonthStart(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function getCalendarDays(month: Date) {
  const start = getMonthStart(month);
  start.setDate(start.getDate() - start.getDay());
  return Array.from({ length: 42 }, (_, index) => {
    const day = new Date(start);
    day.setDate(start.getDate() + index);
    return day;
  });
}

function isSameDay(left: Date | null, right: Date | null) {
  return (
    !!left &&
    !!right &&
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate()
  );
}

/**
 * A date button and a time button, each opening a panel below it, or above
 * it when there isn't room below.
 * Picking a day keeps the time; picking a time keeps the day.
 */
export function DateTimePicker({
  label,
  value,
  onChange,
  placeholder = "Choose a date",
  stepMinutes = 15,
  disabled = false,
}: DateTimePickerProps) {
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const dateTriggerRef = useRef<HTMLButtonElement>(null);
  const timeTriggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const selectedDate = useMemo(() => parseDateTimeInput(value), [value]);
  const fallbackDate = useMemo(() => roundToStep(new Date(), stepMinutes), [stepMinutes]);
  const minuteOptions = useMemo(
    () => Array.from({ length: Math.ceil(60 / stepMinutes) }, (_, index) => index * stepMinutes),
    [stepMinutes],
  );
  const [open, setOpen] = useState<"date" | "time" | null>(null);
  const [placement, setPlacement] = useState<"below" | "above">("below");
  const [visibleMonth, setVisibleMonth] = useState(() => getMonthStart(selectedDate ?? fallbackDate));

  useEffect(() => {
    setVisibleMonth(getMonthStart(selectedDate ?? fallbackDate));
  }, [selectedDate, fallbackDate]);

  // Close on outside click; Escape closes and returns focus to the button that opened it.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(null);
      (open === "date" ? dateTriggerRef : timeTriggerRef).current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  // Open below when the panel fits on screen there, otherwise above; when
  // neither fits, use whichever side the page has room for without growing.
  useLayoutEffect(() => {
    if (!open) return;
    const panel = popoverRef.current;
    const trigger = rootRef.current;
    if (!panel || !trigger) return;
    const needed = panel.offsetHeight + PANEL_GAP + PANEL_MARGIN;
    const rect = trigger.getBoundingClientRect();
    const pageBottom = document.documentElement.scrollHeight - window.scrollY;
    const fitsBelowOnScreen = window.innerHeight - rect.bottom >= needed;
    const fitsAboveOnScreen = rect.top >= needed;
    const fitsBelowOnPage = pageBottom - rect.bottom >= needed;
    setPlacement(
      fitsBelowOnScreen || (!fitsAboveOnScreen && fitsBelowOnPage) ? "below" : "above",
    );
  }, [open]);

  // Scroll just enough to show the whole panel, and center the chosen time.
  useEffect(() => {
    if (!open) return;
    const popover = popoverRef.current;
    const frame = window.requestAnimationFrame(() => {
      popover?.scrollIntoView?.({ block: "nearest" });
      if (open === "time") {
        popover
          ?.querySelectorAll<HTMLElement>("[aria-pressed='true']")
          .forEach((selected) => {
            const list = selected.parentElement;
            if (list) list.scrollTop = selected.offsetTop - list.clientHeight / 2 + selected.clientHeight / 2;
          });
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open, placement]);

  const calendarDays = useMemo(() => getCalendarDays(visibleMonth), [visibleMonth]);
  const today = useMemo(() => new Date(), []);
  const base = selectedDate ?? fallbackDate;
  const selectedHour = base.getHours();
  const selectedMinute = base.getMinutes();

  const selectDay = (day: Date) => {
    onChange(
      formatDateTimeInput(
        new Date(day.getFullYear(), day.getMonth(), day.getDate(), base.getHours(), base.getMinutes(), 0, 0),
      ),
    );
    setOpen(null);
    dateTriggerRef.current?.focus();
  };

  const selectTime = (hour: number, minute: number) => {
    const next = new Date(base);
    next.setHours(hour, minute, 0, 0);
    onChange(formatDateTimeInput(next));
  };

  const shiftMonth = (delta: number) =>
    setVisibleMonth((current) => new Date(current.getFullYear(), current.getMonth() + delta, 1));

  return (
    <div ref={rootRef} className="admin-datetime">
      <button
        ref={dateTriggerRef}
        type="button"
        className="admin-input admin-datetime-trigger"
        disabled={disabled}
        aria-label={`${label} date`}
        aria-expanded={open === "date"}
        aria-haspopup="dialog"
        data-empty={!selectedDate || undefined}
        onClick={() => setOpen((current) => (current === "date" ? null : "date"))}
      >
        <Icon name="calendar" size={16} />
        <span>
          {selectedDate
            ? selectedDate.toLocaleDateString(undefined, {
                weekday: "short",
                month: "short",
                day: "numeric",
                year: "numeric",
              })
            : placeholder}
        </span>
      </button>

      <button
        ref={timeTriggerRef}
        type="button"
        className="admin-input admin-datetime-trigger"
        disabled={disabled || !selectedDate}
        aria-label={`${label} time`}
        aria-expanded={open === "time"}
        aria-haspopup="dialog"
        data-empty={!selectedDate || undefined}
        onClick={() => setOpen((current) => (current === "time" ? null : "time"))}
      >
        <Icon name="clock" size={16} />
        <span className="admin-datetime-time">
          {selectedDate ? `${pad2(selectedHour)}:${pad2(selectedMinute)}` : "Time"}
        </span>
      </button>

      {open === "date" && (
        <div
          ref={popoverRef}
          role="dialog"
          aria-label={`${label} calendar`}
          className="admin-datetime-panel"
          data-panel="date"
          data-placement={placement}
        >
          <div className="admin-datetime-month">
            <button type="button" className="admin-datetime-nav" aria-label="Previous month" onClick={() => shiftMonth(-1)}>
              <Icon name="chevronLeft" size={18} />
            </button>
            <p aria-live="polite">
              {visibleMonth.toLocaleDateString(undefined, { month: "long", year: "numeric" })}
            </p>
            <button type="button" className="admin-datetime-nav" aria-label="Next month" onClick={() => shiftMonth(1)}>
              <Icon name="chevronRight" size={18} />
            </button>
          </div>
          <div className="admin-datetime-weekdays" aria-hidden="true">
            {WEEKDAY_LABELS.map((day) => (
              <span key={day}>{day}</span>
            ))}
          </div>
          <div className="admin-datetime-days">
            {calendarDays.map((day) => (
              <button
                key={day.toDateString()}
                type="button"
                aria-label={day.toLocaleDateString(undefined, {
                  weekday: "long",
                  month: "long",
                  day: "numeric",
                  year: "numeric",
                })}
                aria-pressed={isSameDay(day, selectedDate)}
                aria-current={isSameDay(day, today) ? "date" : undefined}
                data-outside={day.getMonth() !== visibleMonth.getMonth() || undefined}
                onClick={() => selectDay(day)}
              >
                {day.getDate()}
              </button>
            ))}
          </div>
        </div>
      )}

      {open === "time" && (
        <div
          ref={popoverRef}
          role="dialog"
          aria-label={`${label} time picker`}
          className="admin-datetime-panel"
          data-panel="time"
          data-placement={placement}
        >
          <div className="admin-datetime-column">
            <p id={`${id}-hour`}>Hour</p>
            <div role="group" aria-labelledby={`${id}-hour`}>
              {HOUR_OPTIONS.map((hour) => (
                <button
                  key={hour}
                  type="button"
                  aria-pressed={hour === selectedHour}
                  onClick={() => selectTime(hour, selectedMinute)}
                >
                  {pad2(hour)}
                </button>
              ))}
            </div>
          </div>
          <div className="admin-datetime-column">
            <p id={`${id}-minute`}>Minute</p>
            <div role="group" aria-labelledby={`${id}-minute`}>
              {minuteOptions.map((minute) => (
                <button
                  key={minute}
                  type="button"
                  aria-pressed={minute === selectedMinute}
                  onClick={() => selectTime(selectedHour, minute)}
                >
                  {pad2(minute)}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
