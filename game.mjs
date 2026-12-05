export const DIRECTIONS = [
  { bit: 1, dx: 0, dy: -1, opposite: 4 },
  { bit: 2, dx: 1, dy: 0, opposite: 8 },
  { bit: 4, dx: 0, dy: 1, opposite: 1 },
  { bit: 8, dx: -1, dy: 0, opposite: 2 },
];

export const LEVELS = [
  { title: "First contact", size: 5, checkpoints: 0, seed: 117, note: "Make your first connection." },
  { title: "The relay", size: 5, checkpoints: 1, seed: 211, note: "Carry the signal through a cache." },
  { title: "Side channel", size: 6, checkpoints: 1, seed: 349, note: "The route takes a longer turn." },
  { title: "Crosswind", size: 6, checkpoints: 2, seed: 577, note: "Two caches, one clean path." },
  { title: "Afterimage", size: 7, checkpoints: 2, seed: 829, note: "Read the noise. Find the line." },
  { title: "Open circuit", size: 7, checkpoints: 3, seed: 1297, note: "Bring the whole network to life." },
];

export function hashString(value) {
  let hash = 2166136261;
  for (const character of value) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function randomFromSeed(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function rotateMask(mask, turns = 1) {
  let result = mask;
  for (let index = 0; index < ((turns % 4) + 4) % 4; index += 1) {
    result = ((result << 1) | (result >> 3)) & 15;
  }
  return result;
}

function directionBetween(from, to, size) {
  if (to === from - size) return 1;
  if (to === from + 1) return 2;
  if (to === from + size) return 4;
  if (to === from - 1) return 8;
  throw new Error("Path contains nonadjacent cells");
}

export function generatePuzzle({ size, seed, checkpoints = 0 }) {
  if (!Number.isInteger(size) || size < 4 || size > 9) {
    throw new Error("Board size must be between 4 and 9");
  }
  const random = randomFromSeed(seed);
  const path = [];
  const startRow = 1 + Math.floor(random() * (size - 2));
  let row = startRow;
  path.push(row * size);

  // Each column owns one vertical run. The path is self-avoiding by construction.
  for (let column = 0; column < size; column += 1) {
    let target = Math.floor(random() * size);
    if (target === row && column < size - 1) {
      target = (target + 1 + Math.floor(random() * (size - 1))) % size;
    }
    while (row !== target) {
      row += Math.sign(target - row);
      path.push(row * size + column);
    }
    if (column < size - 1) path.push(row * size + column + 1);
  }

  const source = path[0];
  const receiver = path[path.length - 1];
  const checkpointIndices = [];
  for (let index = 0; index < checkpoints; index += 1) {
    const pathPosition = Math.round(((index + 1) * (path.length - 1)) / (checkpoints + 1));
    checkpointIndices.push(path[pathPosition]);
  }
  const checkpointSet = new Set(checkpointIndices);
  const pathSet = new Set(path);
  const cells = Array.from({ length: size * size }, (_, index) => {
    if (pathSet.has(index)) {
      const position = path.indexOf(index);
      const previous = path[position - 1];
      const next = path[position + 1];
      let solutionMask = 0;
      if (previous === undefined) solutionMask |= 8;
      else solutionMask |= directionBetween(index, previous, size);
      if (next === undefined) solutionMask |= 2;
      else solutionMask |= directionBetween(index, next, size);
      const fixed = index === source || index === receiver;
      const turns = fixed ? 0 : 1 + Math.floor(random() * 3);
      return {
        kind: index === source ? "source" : index === receiver ? "receiver" : "relay",
        mask: rotateMask(solutionMask, turns),
        solutionMask,
        checkpoint: checkpointSet.has(index),
        fixed,
        onPath: true,
      };
    }
    const shapes = [5, 10, 3, 6, 12, 9, 1, 2, 4, 8];
    const shape = shapes[Math.floor(random() * shapes.length)];
    return {
      kind: "relay",
      mask: rotateMask(shape, Math.floor(random() * 4)),
      solutionMask: null,
      checkpoint: false,
      fixed: false,
      onPath: false,
    };
  });
  const puzzle = { size, seed, source, receiver, checkpoints: checkpointIndices, cells, path };

  // Daily seeds and future level changes must never begin already solved.
  if (traceSignal(puzzle).solved) {
    const firstRelay = path.find((index) => !cells[index].fixed);
    cells[firstRelay].mask = rotateMask(cells[firstRelay].mask);
  }
  return puzzle;
}

export function traceSignal(puzzle) {
  const { size, cells, source, receiver, checkpoints } = puzzle;
  const order = [source];
  const visited = new Set(order);
  const previous = new Map();

  for (let cursor = 0; cursor < order.length; cursor += 1) {
    const index = order[cursor];
    const x = index % size;
    const y = Math.floor(index / size);
    for (const direction of DIRECTIONS) {
      if (!(cells[index].mask & direction.bit)) continue;
      const nextX = x + direction.dx;
      const nextY = y + direction.dy;
      if (nextX < 0 || nextY < 0 || nextX >= size || nextY >= size) continue;
      const next = nextY * size + nextX;
      if (!(cells[next].mask & direction.opposite) || visited.has(next)) continue;
      visited.add(next);
      previous.set(next, index);
      order.push(next);
    }
  }

  const reachedReceiver = visited.has(receiver);
  const reachedCheckpoints = checkpoints.filter((index) => visited.has(index));
  const route = [];
  if (reachedReceiver) {
    let current = receiver;
    while (current !== undefined) {
      route.unshift(current);
      current = previous.get(current);
    }
  }
  return {
    order,
    visited,
    route,
    reachedReceiver,
    reachedCheckpoints,
    solved: reachedReceiver && reachedCheckpoints.length === checkpoints.length,
  };
}
