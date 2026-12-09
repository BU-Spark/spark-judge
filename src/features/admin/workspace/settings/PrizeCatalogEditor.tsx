import { useEffect, useState } from "react";
import { supportsAutomaticEntry } from "../../../../../shared/prizeEntries";
import { Badge, Button, Checkbox, EmptyState, Field, FieldGrid, inputClass } from "../../ui";
import {
  PRIZE_SCORE_LABELS,
  PRIZE_TYPE_LABELS,
  createPrizeDraft,
  type PrizeDraft,
  type PrizeScoreBasis,
  type PrizeType,
} from "./settingsModel";

function describe(prize: PrizeDraft) {
  if (prize.type === "track" || prize.type === "track_sponsor") return prize.track.trim() || "No track chosen";
  if (prize.type === "sponsor") return prize.sponsorName.trim() || "No sponsor named";
  return prize.entryMode === "automatic" ? "Every team" : "Teams opt in";
}

/** A list of prizes on the left, the selected prize's fields on the right. */
export function PrizeCatalogEditor({
  prizes,
  onChange,
  categories,
  tracks,
}: {
  prizes: PrizeDraft[];
  onChange: (next: PrizeDraft[]) => void;
  categories: string[];
  tracks: string[];
}) {
  const [selected, setSelected] = useState(0);
  useEffect(() => {
    if (selected > prizes.length - 1) setSelected(Math.max(0, prizes.length - 1));
  }, [prizes.length, selected]);

  const prize = prizes[selected];
  const update = (patch: Partial<PrizeDraft>) =>
    onChange(prizes.map((item, index) => (index === selected ? { ...item, ...patch } : item)));
  const add = () => {
    onChange([...prizes, createPrizeDraft(prizes.length, { name: `Prize ${prizes.length + 1}` })]);
    setSelected(prizes.length);
  };
  const remove = () => {
    onChange(prizes.filter((_, index) => index !== selected).map((item, index) => ({ ...item, sortOrder: index })));
    setSelected((current) => Math.max(0, current - 1));
  };
  const move = (to: number) => {
    if (to < 0 || to >= prizes.length) return;
    const copy = [...prizes];
    const [item] = copy.splice(selected, 1);
    copy.splice(to, 0, item);
    onChange(copy.map((entry, index) => ({ ...entry, sortOrder: index })));
    setSelected(to);
  };

  if (prizes.length === 0) {
    return (
      <EmptyState
        title="No prizes yet"
        action={
          <Button icon="plus" onClick={add}>
            Add prize
          </Button>
        }
      >
        Hackathons need at least one prize before results can be published.
      </EmptyState>
    );
  }

  return (
    <div className="admin-prizes">
      <div className="admin-prize-catalog-list">
        <ol>
          {prizes.map((item, index) => (
            <li key={`${item.prizeId ?? "new"}-${index}`}>
              <button type="button" aria-pressed={index === selected} onClick={() => setSelected(index)}>
                <span className="admin-prize-name">{item.name.trim() || `Untitled prize ${index + 1}`}</span>
                <span className="admin-prize-meta">
                  {PRIZE_TYPE_LABELS[item.type]} · {describe(item)}
                </span>
                {!item.isActive && <Badge>Inactive</Badge>}
              </button>
            </li>
          ))}
        </ol>
        <Button size="sm" icon="plus" onClick={add}>
          Add prize
        </Button>
      </div>

      {prize && (
        <div className="admin-prize-detail">
          <div className="admin-row admin-prize-detail-head">
            <h3>{prize.name.trim() || `Prize ${selected + 1}`}</h3>
            <div className="admin-row">
              <Button
                size="sm"
                variant="ghost"
                iconOnly
                icon="chevronUp"
                aria-label="Move prize up"
                disabled={selected === 0}
                onClick={() => move(selected - 1)}
              />
              <Button
                size="sm"
                variant="ghost"
                iconOnly
                icon="chevronDown"
                aria-label="Move prize down"
                disabled={selected === prizes.length - 1}
                onClick={() => move(selected + 1)}
              />
              <Button size="sm" variant="danger" icon="trash" onClick={remove}>
                Delete
              </Button>
            </div>
          </div>
          <FieldGrid>
            <Field label="Prize name">
              <input className={inputClass} value={prize.name} onChange={(e) => update({ name: e.target.value })} />
            </Field>
            <Field label="Type">
              <select
                className={inputClass}
                value={prize.type}
                onChange={(e) => {
                  const type = e.target.value as PrizeType;
                  update({ type, entryMode: supportsAutomaticEntry(type) ? prize.entryMode : "opt_in" });
                }}
              >
                {(Object.keys(PRIZE_TYPE_LABELS) as PrizeType[]).map((type) => (
                  <option key={type} value={type}>
                    {PRIZE_TYPE_LABELS[type]}
                  </option>
                ))}
              </select>
            </Field>
            {(prize.type === "track" || prize.type === "track_sponsor") && (
              <Field label="Track">
                <select className={inputClass} value={prize.track} onChange={(e) => update({ track: e.target.value })}>
                  <option value="">Choose a track</option>
                  {tracks.map((track) => (
                    <option key={track} value={track}>
                      {track}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {(prize.type === "sponsor" || prize.type === "track_sponsor") && (
              <Field label="Sponsor">
                <input
                  className={inputClass}
                  value={prize.sponsorName}
                  onChange={(e) => update({ sponsorName: e.target.value })}
                />
              </Field>
            )}
            {supportsAutomaticEntry(prize.type) && (
              <Field
                label="Entry"
                hint={
                  prize.entryMode === "automatic"
                    ? prize.type === "general"
                      ? "Every team is entered, including teams that already exist."
                      : "Every team in this track is entered, including teams that already exist."
                    : undefined
                }
              >
                <select
                  className={inputClass}
                  value={prize.entryMode}
                  onChange={(e) => update({ entryMode: e.target.value as PrizeDraft["entryMode"] })}
                >
                  <option value="opt_in">Teams opt in</option>
                  <option value="automatic">
                    {prize.type === "general" ? "Every team, automatically" : "Every team in the track, automatically"}
                  </option>
                </select>
              </Field>
            )}
            <Field label="Score hint" hint="Shown beside candidates when you pick winners.">
              <select
                className={inputClass}
                value={prize.scoreBasis}
                onChange={(e) => {
                  const scoreBasis = e.target.value as PrizeScoreBasis;
                  update({ scoreBasis, scoreCategoryNames: scoreBasis === "categories" ? prize.scoreCategoryNames : [] });
                }}
              >
                {(Object.keys(PRIZE_SCORE_LABELS) as PrizeScoreBasis[]).map((basis) => (
                  <option key={basis} value={basis}>
                    {PRIZE_SCORE_LABELS[basis]}
                  </option>
                ))}
              </select>
            </Field>
          </FieldGrid>
          {prize.scoreBasis === "categories" && (
            <fieldset className="admin-prize-categories">
              <legend className="admin-field-label">Categories for this prize</legend>
              {categories.map((category) => (
                <Checkbox
                  key={category}
                  label={category}
                  checked={prize.scoreCategoryNames.includes(category)}
                  onChange={(checked) =>
                    update({
                      scoreCategoryNames: checked
                        ? [...prize.scoreCategoryNames, category]
                        : prize.scoreCategoryNames.filter((name) => name !== category),
                    })
                  }
                />
              ))}
            </fieldset>
          )}
          <Field label="Description" optional>
            <textarea
              className={inputClass}
              rows={3}
              value={prize.description}
              placeholder="What this prize recognizes"
              onChange={(e) => update({ description: e.target.value })}
            />
          </Field>
          <Checkbox
            label="Active"
            hint="Inactive prizes stay saved but aren't offered to teams or required at publication."
            checked={prize.isActive}
            onChange={(isActive) => update({ isActive })}
          />
        </div>
      )}
    </div>
  );
}
