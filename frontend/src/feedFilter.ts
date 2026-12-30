export interface IFeedFilter {
  repository: string;
  event: string;
  action: string;
}

/** Select value meaning "no filter on this field". */
export const ALL = "all";
export const NO_FILTER: IFeedFilter = { repository: ALL, event: ALL, action: ALL };
