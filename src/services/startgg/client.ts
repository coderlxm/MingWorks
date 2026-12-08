import { ClientError, GraphQLClient } from 'graphql-request';
import pLimit from 'p-limit';
import { config } from '../../config/index.js';
import {
  type EventTrackingHeaderResponse,
  type EventTrackingSetsPageResponse,
  type EventTrackingEntrantsPageResponse,
  type EventTrackingStandingsPageResponse,
  type EventSetsByEntrantsResponse,
  type EventEntrantsResponse,
  type UserPlayerResponse,
  type EventBasicResponse,
  type PlayerRecentSetsResponse,
  type PlayerRecentSetNode,
  type TournamentCandidateNode,
  type TournamentCandidatesResponse,
  type TournamentIdentityEntrantNode,
  type TournamentIdentityEventNode,
  type TournamentIdentityParticipantNode,
  type EventFinalPhaseMetaResponse,
  type PhaseSeedsResponse,
  type PhaseSetsResponse,
  type TrackedSetNode,
  type TrackedStandingNode,
  EVENT_TRACKING_HEADER_QUERY,
  EVENT_TRACKING_SETS_PAGE_QUERY,
  EVENT_TRACKING_ENTRANTS_PAGE_QUERY,
  EVENT_TRACKING_STANDINGS_PAGE_QUERY,
  EVENT_SETS_BY_ENTRANTS_QUERY,
  EVENT_ENTRANTS_QUERY,
  USER_PLAYER_QUERY,
  EVENT_BASIC_QUERY,
  PLAYER_RECENT_SETS_QUERY,
  PLAYER_RECENT_SET_NODE_FIELDS,
  TOURNAMENT_CANDIDATES_QUERY,
  TOURNAMENT_IDENTITY_EVENT_FIELDS,
  TOURNAMENT_IDENTITY_PARTICIPANT_FIELDS,
  EVENT_FINAL_PHASE_META_QUERY,
  PHASE_SEEDS_QUERY,
  PHASE_SETS_QUERY,
} from './queries.js';

const STARTGG_GRAPHQL_ENDPOINT = 'https://api.start.gg/gql/alpha';
const STARTGG_REQUEST_TIMEOUT_MS = 15000;
const TRACKING_SETS_PER_PAGE = 120;
const TRACKING_ENTRANTS_PER_PAGE = 200;
const TRACKING_STANDINGS_PER_PAGE = 250;
const ENTRANTS_PER_PAGE = 200;
const PLAYER_RECENT_SETS_PER_PAGE = 100;
const TOURNAMENT_CANDIDATES_PER_PAGE = 200;
const TOURNAMENT_IDENTITY_BATCH_SIZE = 20;
const TOURNAMENT_IDENTITY_PARTICIPANTS_PER_PAGE = 10;
const startggRequestLimit = pLimit(3);
const STARTGG_RATE_WINDOW_MS = 60_000;
const STARTGG_RATE_WINDOW_REQUESTS = 75;
const startggRequestTimes: number[] = [];

async function waitForStartggRequestSlot(): Promise<void> {
  while (true) {
    const now = Date.now();
    while (startggRequestTimes.length > 0 && startggRequestTimes[0]! <= now - STARTGG_RATE_WINDOW_MS) {
      startggRequestTimes.shift();
    }
    if (startggRequestTimes.length < STARTGG_RATE_WINDOW_REQUESTS) {
      startggRequestTimes.push(now);
      return;
    }
    await new Promise<void>(resolve => setTimeout(resolve, startggRequestTimes[0]! + STARTGG_RATE_WINDOW_MS - now));
  }
}

const startggClient = new GraphQLClient(STARTGG_GRAPHQL_ENDPOINT, {
  requestMiddleware: (request) => {
    request.headers = { ...request.headers, Authorization: `Bearer ${config.startggApiToken}` };
    return request;
  },
});

export async function queryStartgg<TData>(query: string, variables: Record<string, unknown>): Promise<TData> {
  if (!config.startggApiToken) {
    throw new Error('STARTGG_API_TOKEN is not set.');
  }
  return startggRequestLimit(async () => {
    await waitForStartggRequestSlot();
    return startggClient.request<TData, Record<string, unknown>>({
      document: query,
      variables,
      signal: AbortSignal.timeout(STARTGG_REQUEST_TIMEOUT_MS),
    });
  });
}

export function describeStartggError(error: unknown): string {
  if (error instanceof ClientError) {
    if (error.response.status === 429) {
      return 'start.gg API 请求过于频繁（HTTP 429），请稍后再次选择。';
    }
    return `start.gg API 请求失败（HTTP ${error.response.status}）。`;
  }
  return error instanceof Error ? error.message : String(error);
}

function normalizeTotalPages(totalPages: number | null | undefined): number {
  if (!totalPages || totalPages < 1) return 1;
  return totalPages;
}

async function collectPages<TPage>(
  firstPage: TPage,
  getTotalPages: (page: TPage) => number | null | undefined,
  fetchPage: (page: number) => Promise<TPage>,
): Promise<TPage[]> {
  const pages = [firstPage];
  let totalPages = normalizeTotalPages(getTotalPages(firstPage));
  while (pages.length < totalPages) {
    const nextPage = pages.length + 1;
    const batch = await Promise.all(Array.from(
      { length: totalPages - pages.length },
      (_, index) => fetchPage(nextPage + index),
    ));
    pages.push(...batch);
    totalPages = Math.max(totalPages, ...batch.map(page => normalizeTotalPages(getTotalPages(page))));
  }
  return pages;
}

async function fetchAllPages<TNode>(
  query: string,
  variables: (page: number, perPage: number) => Record<string, unknown>,
  extractPageData: (data: unknown) => { totalPages: number | null | undefined; nodes: TNode[] } | null,
  perPage: number,
): Promise<TNode[]> {
  const fetchPage = async (page: number) => {
    const data = await queryStartgg<unknown>(query, variables(page, perPage));
    const pageData = extractPageData(data);
    if (!pageData) {
      throw new Error(`start.gg: failed to extract page data for query`);
    }
    return pageData;
  };
  const firstPage = await fetchPage(1);
  const pages = await collectPages(firstPage, page => page.totalPages, fetchPage);
  return pages.flatMap(page => page.nodes);
}

export async function fetchEventHeader(slug: string): Promise<EventTrackingHeaderResponse['event']> {
  const data = await queryStartgg<EventTrackingHeaderResponse>(EVENT_TRACKING_HEADER_QUERY, { slug });
  return data.event;
}

export async function fetchEventFinalPhaseMeta(slug: string): Promise<EventFinalPhaseMetaResponse['event']> {
  const data = await queryStartgg<EventFinalPhaseMetaResponse>(EVENT_FINAL_PHASE_META_QUERY, { slug });
  return data.event;
}

export async function fetchEventState(slug: string): Promise<string | null> {
  const data = await queryStartgg<{ event: { state: string } | null }>(
    'query EventState($slug: String!) { event(slug: $slug) { state } }',
    { slug },
  );
  return data.event?.state ?? null;
}

export async function fetchPhaseSeeds(
  phaseId: number,
  options?: { maxSeedNum?: number },
): Promise<NonNullable<PhaseSeedsResponse['phase']>['seeds']['nodes']> {
  const maxSeedNum = options?.maxSeedNum;
  if (maxSeedNum === undefined) return fetchAllPages(
    PHASE_SEEDS_QUERY,
    (page, perPage) => ({ phaseId, page, perPage }),
    (data: PhaseSeedsResponse) => {
      if (!data.phase) return null;
      return { totalPages: data.phase.seeds.pageInfo?.totalPages, nodes: data.phase.seeds.nodes };
    },
    50,
  );

  const nodes: NonNullable<PhaseSeedsResponse['phase']>['seeds']['nodes'] = [];
  const coveredSeedNums = new Set<number>();
  let totalPages = 1;
  for (let page = 1; page <= totalPages; page += 1) {
    const data = await queryStartgg<PhaseSeedsResponse>(PHASE_SEEDS_QUERY, { phaseId, page, perPage: 50 });
    if (!data.phase) throw new Error('start.gg: failed to extract page data for query');
    nodes.push(...data.phase.seeds.nodes);
    for (const seed of data.phase.seeds.nodes) {
      if (Number.isInteger(seed.seedNum) && seed.seedNum >= 1 && seed.seedNum <= maxSeedNum) {
        coveredSeedNums.add(seed.seedNum);
      }
    }
    if (coveredSeedNums.size === maxSeedNum) break;
    totalPages = normalizeTotalPages(data.phase.seeds.pageInfo?.totalPages);
  }
  return nodes;
}

export async function fetchPhaseTracking(phaseId: number): Promise<{
  eventState: string;
  sets: TrackedSetNode[];
}> {
  const fetchPage = async (page: number) => {
    const data = await queryStartgg<PhaseSetsResponse>(PHASE_SETS_QUERY, {
      phaseId,
      page,
      perPage: TRACKING_SETS_PER_PAGE,
    });
    if (!data.phase) {
      throw new Error(`start.gg phase not found: ${phaseId}`);
    }
    return data.phase;
  };
  const firstPage = await fetchPage(1);
  const pages = await collectPages(firstPage, page => page.sets.pageInfo?.totalPages, fetchPage);
  return { eventState: pages[pages.length - 1]!.event.state, sets: pages.flatMap(page => page.sets.nodes) };
}

export function fetchEventSetsPages(slug: string): Promise<TrackedSetNode[]> {
  return fetchAllPages(
    EVENT_TRACKING_SETS_PAGE_QUERY,
    (page, perPage) => ({ slug, page, perPage }),
    (data: EventTrackingSetsPageResponse) => {
      if (!data.event) return null;
      return { totalPages: data.event.sets.pageInfo?.totalPages, nodes: data.event.sets.nodes };
    },
    TRACKING_SETS_PER_PAGE,
  );
}

export function fetchEventEntrantsPages(slug: string): Promise<EventTrackingEntrantsPageResponse['event']['entrants']['nodes']> {
  return fetchAllPages(
    EVENT_TRACKING_ENTRANTS_PAGE_QUERY,
    (page, perPage) => ({ slug, page, perPage }),
    (data: EventTrackingEntrantsPageResponse) => {
      if (!data.event) return null;
      return { totalPages: data.event.entrants.pageInfo?.totalPages, nodes: data.event.entrants.nodes };
    },
    TRACKING_ENTRANTS_PER_PAGE,
  );
}

export function fetchEventStandings(slug: string): Promise<TrackedStandingNode[]> {
  return fetchAllPages(
    EVENT_TRACKING_STANDINGS_PAGE_QUERY,
    (page, perPage) => ({ slug, page, perPage }),
    (data: EventTrackingStandingsPageResponse) => {
      if (!data.event) return null;
      return { totalPages: data.event.standings.pageInfo?.totalPages, nodes: data.event.standings.nodes };
    },
    TRACKING_STANDINGS_PER_PAGE,
  );
}

export async function fetchEntrantStandings(entrantIds: number[]): Promise<TrackedStandingNode[]> {
  const variables = Object.fromEntries(entrantIds.map((entrantId, index) => [`entrantId${index}`, entrantId]));
  const declarations = entrantIds.map((_, index) => `$entrantId${index}: ID!`).join(', ');
  const fields = entrantIds.map((_, index) => `
    entrant${index}: entrant(id: $entrantId${index}) {
      id
      standing {
        placement
        isFinal
      }
    }
  `).join('');
  const data = await queryStartgg<Record<string, {
    id: number;
    standing: { placement: number; isFinal: boolean | null } | null;
  } | null>>(`query EntrantStandings(${declarations}) {${fields}}`, variables);
  return Object.values(data).flatMap((entrant) => entrant?.standing
    ? [{ placement: entrant.standing.placement, isFinal: entrant.standing.isFinal, entrant: { id: entrant.id } }]
    : []);
}

export async function fetchEventSetsByEntrants(slug: string, entrantIds: number[]): Promise<{ eventState: string; sets: TrackedSetNode[] }> {
  const fetchPage = async (page: number) => {
    const data = await queryStartgg<EventSetsByEntrantsResponse>(EVENT_SETS_BY_ENTRANTS_QUERY, {
      slug, entrantIds, page, perPage: TRACKING_SETS_PER_PAGE,
    });
    if (!data.event) throw new Error('start.gg: failed to extract page data for query');
    return data.event;
  };
  const firstPage = await fetchPage(1);
  const pages = await collectPages(firstPage, page => page.sets.pageInfo?.totalPages, fetchPage);
  return { eventState: pages[pages.length - 1]!.state, sets: pages.flatMap(page => page.sets.nodes) };
}

export function fetchEventEntrantsDetailed(slug: string): Promise<EventEntrantsResponse['event']['entrants']['nodes']> {
  return fetchAllPages(
    EVENT_ENTRANTS_QUERY,
    (page, perPage) => ({ slug, page, perPage }),
    (data: EventEntrantsResponse) => {
      if (!data.event) return null;
      return { totalPages: data.event.entrants.pageInfo?.totalPages, nodes: data.event.entrants.nodes };
    },
    ENTRANTS_PER_PAGE,
  );
}

export async function fetchEventBasic(slug: string): Promise<EventBasicResponse['event']> {
  const data = await queryStartgg<EventBasicResponse>(EVENT_BASIC_QUERY, { slug });
  return data.event;
}

export async function fetchUserPlayer(slug: string): Promise<UserPlayerResponse['user']> {
  const data = await queryStartgg<UserPlayerResponse>(USER_PLAYER_QUERY, { slug });
  return data.user;
}

export async function fetchPlayerRecentSets(playerId: number, updatedAfter: number): Promise<PlayerRecentSetNode[]> {
  return fetchAllPages(
    PLAYER_RECENT_SETS_QUERY,
    (page, perPage) => ({ playerId, playerIds: [playerId], updatedAfter, page, perPage }),
    (data: PlayerRecentSetsResponse) => {
      if (!data.player) return null;
      return { totalPages: data.player.sets.pageInfo?.totalPages, nodes: data.player.sets.nodes };
    },
    PLAYER_RECENT_SETS_PER_PAGE,
  );
}

export async function fetchPlayersRecentSets(playerIds: number[], updatedAfter: number): Promise<Map<number, PlayerRecentSetNode[]>> {
  const batches = splitIntoBatches([...new Set(playerIds)], 8);
  const results = await Promise.all(batches.map(async (batch) => {
    const declarations = batch.flatMap((_, index) => [`$playerId${index}: ID!`, `$playerIds${index}: [ID!]!`]);
    const fields = batch.map((_, index) => `
      player${index}: player(id: $playerId${index}) {
        id
        sets(page: 1, perPage: 25, filters: { playerIds: $playerIds${index}, updatedAfter: $updatedAfter }) {
          pageInfo { totalPages }
          nodes { ${PLAYER_RECENT_SET_NODE_FIELDS} }
        }
      }
    `).join('');
    const variables: Record<string, unknown> = { updatedAfter };
    batch.forEach((playerId, index) => {
      variables[`playerId${index}`] = playerId;
      variables[`playerIds${index}`] = [playerId];
    });
    const data = await queryStartgg<Record<string, PlayerRecentSetsResponse['player']>>(
      `query PlayersRecentSets(${[...declarations, '$updatedAfter: Timestamp'].join(', ')}) {${fields}}`,
      variables,
    );
    const firstPages = batch.map((playerId, index) => {
      const player = data[`player${index}`];
      if (!player) throw new Error('start.gg: failed to extract page data for query');
      return { playerId, sets: player.sets };
    });
    return Promise.all(firstPages.map(async ({ playerId, sets }) => {
      const pages = await collectPages(sets, page => page.pageInfo?.totalPages, async (page) => {
        const data = await queryStartgg<PlayerRecentSetsResponse>(PLAYER_RECENT_SETS_QUERY, {
          playerId, playerIds: [playerId], updatedAfter, page, perPage: 25,
        });
        if (!data.player) throw new Error('start.gg: failed to extract page data for query');
        return data.player.sets;
      });
      return [playerId, pages.flatMap(page => page.nodes)] as [number, PlayerRecentSetNode[]];
    }));
  }));
  return new Map(results.flat());
}

export function fetchTournamentCandidates(
  videogameId: number,
  computedUpdatedAt: number,
): Promise<TournamentCandidateNode[]> {
  return fetchAllPages(
    TOURNAMENT_CANDIDATES_QUERY,
    (page, perPage) => ({ videogameId, computedUpdatedAt, page, perPage }),
    (data: TournamentCandidatesResponse) => {
      return {
        totalPages: data.tournaments.pageInfo?.totalPages,
        nodes: data.tournaments.nodes,
      };
    },
    TOURNAMENT_CANDIDATES_PER_PAGE,
  );
}

export interface StartggIdentityQueryPlayer {
  watchPlayerId: number;
  userId: number | null;
  gamerTag: string | null;
}

export interface StartggCandidateEntrantIdentity {
  tournamentId: number;
  participantId: number | null;
  eventId: number;
  eventName: string;
  eventSlug: string;
  entrantId: number;
  entrantName: string;
  userId: number | null;
  playerId: number | null;
  gamerTag: string | null;
}

interface TournamentIdentityConnection {
  pageInfo: {
    totalPages: number | null;
  } | null;
  nodes: TournamentIdentityParticipantNode[];
}

function splitIntoBatches<T>(values: T[], size: number): T[][] {
  const batches: T[][] = [];
  for (let index = 0; index < values.length; index += size) {
    batches.push(values.slice(index, index + size));
  }
  return batches;
}

function buildTournamentIdentityQuery(
  tournamentCount: number,
  players: StartggIdentityQueryPlayer[],
): string {
  const userPlayers = players.filter((player) => player.userId !== null);
  const gamerTagPlayers = players.filter((player) => player.gamerTag !== null);
  const declarations = [
    ...Array.from({ length: tournamentCount }, (_, index) => `$tournamentId${index}: ID!`),
    ...(userPlayers.length > 0 ? ['$videogameIds: [ID]!'] : []),
    ...userPlayers.map((player) => `$userId${player.watchPlayerId}: ID!`),
    ...gamerTagPlayers.map((player) => `$gamerTag${player.watchPlayerId}: String!`),
    ...(gamerTagPlayers.length > 0 ? ['$participantPage: Int!', '$participantPerPage: Int!'] : []),
  ].join(', ');
  const userEntrantFields = userPlayers.map((player) => `
    userEntrant${player.watchPlayerId}: userEntrant(userId: $userId${player.watchPlayerId}) {
      id
      name
    }
  `).join('');
  const participantFields = gamerTagPlayers.map((player) => `
    participant${player.watchPlayerId}: participants(query: {
      page: $participantPage
      perPage: $participantPerPage
      filter: { gamerTag: $gamerTag${player.watchPlayerId} }
    }) {
      ${TOURNAMENT_IDENTITY_PARTICIPANT_FIELDS}
    }
  `).join('');
  const tournamentFields = Array.from({ length: tournamentCount }, (_, index) => `
    tournament${index}: tournament(id: $tournamentId${index}) {
      id
      ${userPlayers.length > 0 ? `events(filter: { videogameId: $videogameIds }) {
        ${TOURNAMENT_IDENTITY_EVENT_FIELDS}
        ${userEntrantFields}
      }` : ''}
      ${participantFields}
    }
  `).join('');
  return `query TournamentCandidateIdentities(${declarations}) {${tournamentFields}}`;
}

async function fetchTournamentIdentityBatch(
  tournaments: TournamentCandidateNode[],
  players: StartggIdentityQueryPlayer[],
  videogameId: number,
): Promise<StartggCandidateEntrantIdentity[]> {
  const userPlayers = players.filter((player) => player.userId !== null);
  const gamerTagPlayers = players.filter((player) => player.gamerTag !== null);
  if (userPlayers.length === 0 && gamerTagPlayers.length === 0) return [];

  const query = buildTournamentIdentityQuery(tournaments.length, players);
  const variables: Record<string, unknown> = {};
  tournaments.forEach((tournament, index) => {
    variables[`tournamentId${index}`] = tournament.id;
  });
  userPlayers.forEach((player) => {
    variables[`userId${player.watchPlayerId}`] = player.userId;
  });
  if (userPlayers.length > 0) {
    variables.videogameIds = [videogameId];
  }
  gamerTagPlayers.forEach((player) => {
    variables[`gamerTag${player.watchPlayerId}`] = player.gamerTag;
  });
  if (gamerTagPlayers.length > 0) {
    variables.participantPerPage = TOURNAMENT_IDENTITY_PARTICIPANTS_PER_PAGE;
  }

  const identities: StartggCandidateEntrantIdentity[] = [];
  let participantPage = 1;
  let totalParticipantPages = 1;
  while (participantPage <= totalParticipantPages) {
    if (gamerTagPlayers.length > 0) {
      variables.participantPage = participantPage;
    }
    const data = await queryStartgg<Record<string, unknown>>(query, variables);
    let pageTotal = 1;

    tournaments.forEach((tournament, tournamentIndex) => {
      const tournamentData = data[`tournament${tournamentIndex}`] as Record<string, unknown> | null;
      if (!tournamentData) {
        throw new Error(`start.gg tournament not found during identity discovery: ${tournament.id}`);
      }

      if (participantPage === 1) {
        const events = (tournamentData.events ?? []) as Array<TournamentIdentityEventNode & Record<string, unknown>>;
        for (const event of events) {
          if (!event.slug) {
            throw new Error(`start.gg event missing slug during identity discovery: ${event.id}`);
          }
          for (const player of userPlayers) {
            const entrant = event[`userEntrant${player.watchPlayerId}`] as TournamentIdentityEntrantNode | null;
            if (!entrant) continue;
            identities.push({
              tournamentId: tournament.id,
              participantId: null,
              eventId: event.id,
              eventName: event.name,
              eventSlug: event.slug,
              entrantId: entrant.id,
              entrantName: entrant.name,
              userId: player.userId,
              playerId: null,
              gamerTag: null,
            });
          }
        }
      }

      for (const player of gamerTagPlayers) {
        const connection = tournamentData[`participant${player.watchPlayerId}`] as TournamentIdentityConnection | undefined;
        if (!connection) {
          throw new Error(`start.gg participant identity result missing: ${tournament.id}/${player.watchPlayerId}`);
        }
        pageTotal = Math.max(pageTotal, normalizeTotalPages(connection.pageInfo?.totalPages));
        for (const participant of connection.nodes) {
          for (const entrant of participant.entrants) {
            const event = entrant.event;
            if (!event || event.videogame?.id !== videogameId) continue;
            if (!event.slug) {
              throw new Error(`start.gg participant event missing slug during identity discovery: ${event.id}`);
            }
            identities.push({
              tournamentId: tournament.id,
              participantId: participant.id,
              eventId: event.id,
              eventName: event.name,
              eventSlug: event.slug,
              entrantId: entrant.id,
              entrantName: entrant.name,
              userId: participant.user?.id ?? null,
              playerId: participant.player?.id ?? null,
              gamerTag: participant.gamerTag,
            });
          }
        }
      }
    });

    totalParticipantPages = pageTotal;
    participantPage += 1;
  }
  return identities;
}

export interface FeaturedSeedPhaseMeta {
  phaseId: number;
  phaseName: string;
  numSeeds: number;
}

function selectFeaturedSeedPhase(phases: Array<{
  id: number;
  name: string;
  phaseOrder: number;
  numSeeds: number | null;
  state: string;
}>): FeaturedSeedPhaseMeta | null {
  const best = phases
    .filter((item) => item.numSeeds !== null && item.numSeeds > 0)
    .sort((a, b) => {
      if (b.numSeeds! !== a.numSeeds!) return b.numSeeds! - a.numSeeds!;
      return a.phaseOrder - b.phaseOrder;
    })[0];
  if (!best || best.numSeeds === null) return null;
  return { phaseId: best.id, phaseName: best.name, numSeeds: best.numSeeds };
}

export async function fetchFeaturedSeedPhaseMeta(slug: string): Promise<FeaturedSeedPhaseMeta | null> {
  const data = await queryStartgg<EventFinalPhaseMetaResponse>(EVENT_FINAL_PHASE_META_QUERY, { slug });
  if (!data.event) return null;
  return selectFeaturedSeedPhase(data.event.phases);
}

export async function fetchTournamentCandidateIdentities(
  tournaments: TournamentCandidateNode[],
  players: StartggIdentityQueryPlayer[],
  videogameId: number,
): Promise<StartggCandidateEntrantIdentity[]> {
  const identities: StartggCandidateEntrantIdentity[] = [];
  for (const batch of splitIntoBatches(tournaments, TOURNAMENT_IDENTITY_BATCH_SIZE)) {
    identities.push(...await fetchTournamentIdentityBatch(batch, players, videogameId));
  }
  return identities;
}
