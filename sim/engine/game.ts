/**
 * Plays one hand of No-Limit Hold'em: post blinds → deal → up to four betting rounds → showdown →
 * chip changes per position.
 *
 * Cards come from fixed deck slots: position p gets deck[2p] and deck[2p+1], and the board is the
 * next five cards, whether or not anyone is left to see them. So replaying the same deck with the
 * agents in different seats (duplicate dealing, S4) gives every seat exactly the same cards.
 */
import type { Agent } from "../agents/types";
import { newDeck, type Card } from "./cards";
import { evaluate } from "./evaluator";
import { refundUncalled, settlePots } from "./pots";
import { Rng, mix32 } from "./rng";
import {
  BB, MAX_ACTIONS_PER_STREET, SB, STACK, geometry, legalActions, type Street, type TableState,
} from "./rules";
import { buildView, type Action, type ActionRecord } from "./view";

export interface HandResult {
  /** Chips won (+) or lost (−) by each position. Always sums to 0. */
  deltas: number[];
  /** Two or more players reached the end of the river (or were all-in before it). */
  showdown: boolean;
  /** Last street reached (0 = preflop … 3 = river). */
  lastStreet: Street;
  holes: [Card, Card][];
  board: Card[];
  history: ActionRecord[];
}

export interface HandOptions {
  /** Starting stacks per position. Default: 100 BB each (the experiments always use the default;
   *  tests use short stacks to reach rules that equal stacks never trigger, like a short all-in). */
  stacks?: readonly number[];
}

/** Plays a hand dealt from `deck` (52 shuffled cards). `agentRng` feeds any bot randomness. */
export function playHand(agents: readonly Agent[], deck: Uint8Array, agentRng: Rng, opts: HandOptions = {}): HandResult {
  const n = agents.length;
  if (opts.stacks && (opts.stacks.length !== n || opts.stacks.some((x) => !Number.isInteger(x) || x <= BB)))
    throw new Error("stacks: one whole number above 1 BB per position");
  const geo = geometry(n);
  const holes: [Card, Card][] = [];
  for (let p = 0; p < n; p++) holes.push([deck[2 * p], deck[2 * p + 1]]);
  const fullBoard: Card[] = Array.from(deck.subarray(2 * n, 2 * n + 5));

  const s: TableState = {
    geo,
    street: 0,
    stack: opts.stacks ? opts.stacks.slice() : new Array(n).fill(STACK),
    bet: new Array(n).fill(0),
    contrib: new Array(n).fill(0),
    folded: new Array(n).fill(false),
    allIn: new Array(n).fill(false),
    acted: new Array(n).fill(false),
    lastLevel: new Array(n).fill(0),
    currentBet: 0,
    minRaise: BB,
    raises: 0,
    limpers: 0,
  };
  const history: ActionRecord[] = [];

  const put = (p: number, amount: number) => {
    s.stack[p] -= amount;
    s.bet[p] += amount;
    s.contrib[p] += amount;
    if (s.stack[p] === 0) s.allIn[p] = true;
  };
  const inHand = () => {
    let k = 0;
    for (let p = 0; p < n; p++) if (!s.folded[p]) k++;
    return k;
  };
  const othersCanAct = (p: number) => {
    for (let q = 0; q < n; q++) if (q !== p && !s.folded[q] && !s.allIn[q]) return true;
    return false;
  };
  const needsToAct = (p: number) =>
    !s.folded[p] && !s.allIn[p] && (s.bet[p] < s.currentBet || (!s.acted[p] && othersCanAct(p)));

  // Blinds
  put(geo.sbPos, SB);
  history.push({ street: 0, position: geo.sbPos, type: "post", amount: SB, to: SB, allIn: false });
  put(geo.bbPos, BB);
  history.push({ street: 0, position: geo.bbPos, type: "post", amount: BB, to: BB, allIn: false });
  s.currentBet = BB;

  let board: Card[] = [];
  let lastStreet: Street = 0;
  for (let street = 0 as Street; street <= 3; street++) {
    if (inHand() === 1) break;
    lastStreet = street;
    if (street > 0) {
      board = fullBoard.slice(0, street + 2);
      s.street = street;
      s.bet.fill(0);
      s.acted.fill(false);
      s.lastLevel.fill(0);
      s.currentBet = 0;
      s.minRaise = BB;
      s.raises = 0;
    }

    const order = street === 0 ? geo.preflopOrder : geo.postflopOrder;
    let actions = 0;
    for (let i = 0, idle = 0; idle < n && inHand() > 1; i = (i + 1) % n) {
      const p = order[i];
      if (!needsToAct(p)) { idle++; continue; }
      idle = 0;
      if (++actions > MAX_ACTIONS_PER_STREET) throw new Error(`More than ${MAX_ACTIONS_PER_STREET} actions on one street`);

      const legal = legalActions(s, p);
      const view = buildView(s, p, holes[p], board, history, legal, BB);
      const a: Action = agents[p].act(view, agentRng);
      const before = s.currentBet;

      switch (a.type) {
        case "fold":
          if (!legal.canFold) throw illegal(agents[p], a, legal);
          s.folded[p] = true;
          history.push({ street, position: p, type: "fold", amount: 0, to: s.bet[p], allIn: false });
          break;
        case "check":
          if (!legal.canCheck) throw illegal(agents[p], a, legal);
          history.push({ street, position: p, type: "check", amount: 0, to: s.bet[p], allIn: false });
          break;
        case "call":
          if (!legal.canCall) throw illegal(agents[p], a, legal);
          put(p, legal.callAmount);
          if (street === 0 && s.raises === 0) s.limpers++;
          history.push({ street, position: p, type: "call", amount: legal.callAmount, to: s.bet[p], allIn: s.allIn[p] });
          break;
        case "raise": {
          if (!legal.raises.includes(a.to)) throw illegal(agents[p], a, legal);
          const amount = a.to - s.bet[p];
          put(p, amount);
          const increment = a.to - before;
          if (increment >= s.minRaise) s.minRaise = increment; // a full raise; a short all-in leaves it
          s.currentBet = a.to;
          s.raises++;
          history.push({ street, position: p, type: legal.raiseKind, amount, to: a.to, allIn: s.allIn[p] });
          break;
        }
        default:
          throw illegal(agents[p], a, legal);
      }
      s.acted[p] = true;
      s.lastLevel[p] = s.currentBet;
    }
  }

  // Settle
  const contrib = s.contrib.slice();
  refundUncalled(contrib);
  const showdown = inHand() > 1;
  const strength = new Array<number>(n).fill(-1);
  if (showdown) {
    board = fullBoard; // run out the rest of the board if players were all-in early
    const seven = new Uint8Array(7);
    seven.set(fullBoard, 2);
    for (let p = 0; p < n; p++) {
      if (s.folded[p]) continue;
      seven[0] = holes[p][0];
      seven[1] = holes[p][1];
      strength[p] = evaluate(seven);
    }
  }
  const payout = settlePots(contrib, s.folded, strength, geo.postflopOrder);
  const deltas = new Array<number>(n);
  let sum = 0;
  for (let p = 0; p < n; p++) {
    deltas[p] = payout[p] - contrib[p];
    sum += deltas[p];
  }
  if (sum !== 0) throw new Error(`Chips not conserved: deltas sum to ${sum}`);
  for (let p = 0; p < n; p++) if (s.stack[p] < 0) throw new Error(`Position ${p} has a negative stack`);
  return { deltas, showdown, lastStreet, holes, board, history };
}

/** Deals and plays hand `seed`: one stream shuffles the deck, a separate one feeds the bots. */
export function playSeededHand(agents: readonly Agent[], seed: number): HandResult {
  const deck = new Rng(seed).shuffle(newDeck());
  return playHand(agents, deck, new Rng(mix32(seed ^ 0xa5a5a5a5)));
}

function illegal(agent: Agent, a: Action, legal: unknown): Error {
  return new Error(`${agent.name} chose an illegal action ${JSON.stringify(a)}; legal: ${JSON.stringify(legal)}`);
}
