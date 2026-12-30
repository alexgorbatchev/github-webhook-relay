import type { ReactElement } from "react";
import { Field, FieldLabel, OptionSelect } from "@alexgorbatchev/shadcn";
import type { StreamSummary } from "../trpc";

import { ALL, type IFeedFilter } from "../feedFilter";

interface IOption {
  value: string;
  label: string;
}

interface IEventFiltersProps {
  summary: StreamSummary | undefined;
  filter: IFeedFilter;
  onChange: (filter: IFeedFilter) => void;
}

interface IFilterSelectProps {
  id: string;
  /** The name its use is counted under. */
  feature: string;
  label: string;
  options: IOption[];
  value: string;
  onChange: (value: string) => void;
}

function FilterSelect({ id, feature, label, options, value, onChange }: IFilterSelectProps): ReactElement {
  return (
    <div className="min-w-48 flex-1">
      <Field>
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        <OptionSelect
          analytics={{ id: feature }}
          id={id}
          options={options}
          value={value}
          onValueChange={onChange}
          width="full"
        />
      </Field>
    </div>
  );
}

function withAll(label: string, names: string[], selected: string): IOption[] {
  // Keep a selected value listed even after it ages out of the stream.
  const values = selected !== ALL && !names.includes(selected) ? [selected, ...names] : names;
  return [{ value: ALL, label }, ...values.map((name) => ({ value: name, label: name }))];
}

export function EventFilters({ summary, filter, onChange }: IEventFiltersProps): ReactElement {
  const repositories = summary?.repositories.map((count) => count.name) ?? [];
  const events = summary?.events.map((count) => count.name) ?? [];
  const actions = (summary?.actions ?? [])
    .map((count) => count.name.split("."))
    .filter(([event]) => filter.event === ALL || event === filter.event)
    .map(([, action = ""]) => action)
    .filter((action, index, all) => action !== "none" && all.indexOf(action) === index);
  return (
    <div data-testid="EventFilters" className="flex flex-wrap gap-3">
      <FilterSelect
        id="filter-repository"
        feature="event-filters.repository"
        label="Repository"
        options={withAll("All repositories", repositories, filter.repository)}
        value={filter.repository}
        onChange={(repository) => onChange({ ...filter, repository })}
      />
      <FilterSelect
        id="filter-event"
        feature="event-filters.event"
        label="Event"
        options={withAll("All events", events, filter.event)}
        value={filter.event}
        onChange={(event) => onChange({ ...filter, event, action: ALL })}
      />
      <FilterSelect
        id="filter-action"
        feature="event-filters.action"
        label="Action"
        options={withAll("All actions", actions, filter.action)}
        value={filter.action}
        onChange={(action) => onChange({ ...filter, action })}
      />
    </div>
  );
}
