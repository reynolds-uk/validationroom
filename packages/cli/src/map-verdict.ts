// What a map's result comes to. The `map` command, the pull request comment and
// the GitHub check all take their answer from here, so they can't disagree.

export interface MapAnswer {
  ran: boolean;
  opened?: readonly unknown[];
  /** Open and not agreed to, whether it is new or was open before. */
  open_unconfirmed?: readonly unknown[];
  secrets?: readonly unknown[];
}

/** 0: everything open was agreed to. 1: something needs the owner. 2: the app couldn't be asked. */
export type MapExit = 0 | 1 | 2;

export function mapExit(map: MapAnswer): MapExit {
  if (map.ran !== true) {
    return 2;
  }
  return (map.opened ?? []).length + (map.open_unconfirmed ?? []).length + (map.secrets ?? []).length > 0 ? 1 : 0;
}
