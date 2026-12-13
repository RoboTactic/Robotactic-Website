import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';

/*
  Where a game screen's state comes from. The screens keep all of their rendering; only the source of
  the state changes, and every hook below runs in the same order in Practice and in League.

  Practice (league is null): the screen's own reducer and initial state, exactly as before.

  League, stepped games (Robo Pairs, Robo Recall, Circuit Rush): the state on screen is the server's
  view. dispatch(action) sends the action, and the screen shows the server's answer; nothing is decided
  on the device. toState(view, previous) turns a view into the state the screen renders.

  League, streamed games (Robo Factory, Robo Snake): the device plays on its own clock, as in Practice,
  from the content the server revealed, and sends what it did; the server replays it with the same
  rules and measures the time. merge(state, reveal) adds revealed content; flushNow(action, before,
  after) says when to send at once (everything else goes at least every FLUSH_MS).

  → { state, dispatch, league } where league is null in Practice, else
    { response, problem, rejected, finished, flush }:
      response  the server's latest response (its `league` carries the result at the end)
      problem   a code once the round cannot go on (expired, offline after retries…)
      rejected  grows each time the server refused an action (the screen says so; the view stays true)
*/
export const FLUSH_MS = 1000;
export const BATCH_MAX = 150; // under the server's per-batch limit (200 by the approved defaults)
const REVEAL = '__league_reveal';
const noop = () => {};

export function useRoundState({ league, mode, reducer, initPractice, toState, initLeague, merge, flushNow }) {
  // Practice: the same reducer and initial state the screen always had (not built at all in League).
  const [practiceState, practiceDispatch] = useReducer(reducer, null, () => (league ? null : initPractice()));

  const client = league?.client ?? null;
  const [response, setResponse] = useState(client?.latest ?? null);
  const [problem, setProblem] = useState(client?.stopped?.code ?? null);
  const [rejected, setRejected] = useState(0);

  // Streamed: the device's own copy, with revealed content merged in.
  const streamed = Boolean(client) && mode === 'streamed';
  const local = useCallback((state, action) => (action.type === REVEAL ? merge(state, action.reveal) : reducer(state, action)), [reducer, merge]);
  const [localState, localDispatch] = useReducer(local, null, () => (streamed ? merge(initLeague(client.latest), client.latest.reveal ?? {}) : null));
  const localRef = useRef(localState);
  localRef.current = localState;
  const buffer = useRef([]);

  useEffect(() => {
    if (!client) return undefined;
    return client.subscribe((latest, error) => {
      setResponse(latest);
      if (streamed && latest.reveal) localDispatch({ type: REVEAL, reveal: latest.reveal });
      if (error) setProblem(error.code);
    });
  }, [client, streamed]);

  const flush = useCallback(() => {
    if (!streamed || client.stopped) return;
    while (buffer.current.length) {
      const batch = buffer.current.splice(0, BATCH_MAX);
      client.send(batch).catch(noop); // a refused or lost batch stops the client; the subscription reports it
    }
  }, [client, streamed]);
  useEffect(() => {
    if (!streamed) return undefined;
    const timer = window.setInterval(flush, FLUSH_MS);
    return () => window.clearInterval(timer);
  }, [streamed, flush]);

  const steppedDispatch = useCallback((action) => {
    client.send([action]).catch((error) => { if (error.rejected) setRejected((count) => count + 1); });
  }, [client]);
  const streamedDispatch = useCallback((action) => {
    const before = localRef.current;
    const after = reducer(before, action);
    localRef.current = after;
    buffer.current.push(action);
    localDispatch(action);
    if (flushNow(action, before, after)) flush();
  }, [reducer, flushNow, flush]);

  // Stepped: the server's view as the screen's state (memoised per response).
  const previous = useRef(null);
  const viewState = useMemo(() => {
    if (!client || streamed || !response) return null;
    const next = toState(response.view, previous.current);
    previous.current = next;
    return next;
  }, [response]); // eslint-disable-line react-hooks/exhaustive-deps -- toState is pure and fixed per game

  if (!client) return { state: practiceState, dispatch: practiceDispatch, league: null };
  const meta = { response, problem, rejected, finished: Boolean(response?.done), flush };
  return streamed
    ? { state: localState, dispatch: streamedDispatch, league: meta }
    : { state: viewState, dispatch: steppedDispatch, league: meta };
}

/*
  Streamed games tell the server when the round stops and starts again (pause, Settings, a hidden tab,
  a phone turned to portrait): the server's clock leaves those spans out of its checks.
*/
export function usePauseSignal(league, dispatch, frozen, active) {
  const sent = useRef(false);
  useEffect(() => {
    if (!league || !active) return;
    if (frozen && !sent.current) { sent.current = true; dispatch({ type: 'pause' }); }
    if (!frozen && sent.current) { sent.current = false; dispatch({ type: 'resume' }); }
  }, [league, dispatch, frozen, active]);
}
