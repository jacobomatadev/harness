import { AvoidLib, type ConnEndLike, type ShapeRef } from 'libavoid-js'

export interface Point {
  x: number
  y: number
}

export interface Rectangle extends Point {
  width: number
  height: number
}

export interface Wire {
  id: string
  points: readonly Point[]
}

type Directions = ReturnType<typeof AvoidLib.getInstance>['ConnDirFlag']

const AROUND = 8
const APART = 6
const BEND = 40
const TOUCH = 1

let loading: Promise<void> | null = null

export async function routed(
  obstacles: readonly Rectangle[],
  wires: readonly Wire[],
): Promise<Map<string, Point[]>> {
  if (wires.length === 0) return new Map()
  loading ??= AvoidLib.avoidLib === undefined ? AvoidLib.load() : null
  await loading
  const avoid = AvoidLib.getInstance()
  const router = new avoid.Router(avoid.RouterFlag.OrthogonalRouting)
  try {
    router.setRoutingParameter(
      avoid.RoutingParameter.shapeBufferDistance,
      AROUND,
    )
    router.setRoutingParameter(
      avoid.RoutingParameter.idealNudgingDistance,
      APART,
    )
    router.setRoutingParameter(avoid.RoutingParameter.segmentPenalty, BEND)
    router.setRoutingOption(
      avoid.RoutingOption.nudgeSharedPathsWithCommonEndPoint,
      false,
    )
    const ends = new Ends(
      avoid.ConnDirFlag,
      obstacles.map((box) => [box, router.addShape(box)] as const),
    )
    const connectors = wires.flatMap((wire) => {
      const [start, second] = wire.points
      const [beforeEnd, end] = wire.points.slice(-2)
      if (
        start === undefined ||
        second === undefined ||
        end === undefined ||
        beforeEnd === undefined
      )
        return []

      return [
        [
          wire.id,
          router.addConnector(ends.at(start, second), ends.at(end, beforeEnd)),
        ] as const,
      ]
    })
    router.processTransaction()

    return new Map(
      connectors.map(([id, connector]) => [
        id,
        connector.displayRoute().map(({ x, y }) => ({ x, y })),
      ]),
    )
  } finally {
    router.delete()
  }
}

class Ends {
  readonly #directions: Directions
  readonly #shapes: readonly (readonly [Rectangle, ShapeRef])[]
  readonly #pins = new Map<string, number>()

  constructor(
    directions: Directions,
    shapes: readonly (readonly [Rectangle, ShapeRef])[],
  ) {
    this.#directions = directions
    this.#shapes = shapes
  }

  at(point: Point, toward: Point): ConnEndLike {
    const directions = this.#leaving(point, toward)
    const found = this.#shapes.find(([box]) => isOnEdge(point, box))
    if (found === undefined) return { x: point.x, y: point.y, directions }
    const [box, shape] = found
    const key = `${String(shape.id())}|${String(point.x)}|${String(point.y)}`
    const known = this.#pins.get(key)
    if (known !== undefined) return { shape, pin: known }
    const classId = this.#pins.size + 1
    shape
      .addPin({
        classId,
        x: point.x - box.x,
        y: point.y - box.y,
        proportional: false,
        directions,
      })
      .setExclusive(false)
    this.#pins.set(key, classId)

    return { shape, pin: classId }
  }

  #leaving(point: Point, toward: Point): number {
    const { ConnDirUp, ConnDirDown, ConnDirLeft, ConnDirRight } =
      this.#directions
    const dx = toward.x - point.x
    const dy = toward.y - point.y
    if (Math.abs(dx) >= Math.abs(dy)) return dx < 0 ? ConnDirLeft : ConnDirRight

    return dy < 0 ? ConnDirUp : ConnDirDown
  }
}

function isOnEdge(point: Point, box: Rectangle): boolean {
  const right = box.x + box.width
  const bottom = box.y + box.height
  const isWithin =
    point.x >= box.x - TOUCH &&
    point.x <= right + TOUCH &&
    point.y >= box.y - TOUCH &&
    point.y <= bottom + TOUCH
  const isOnSide =
    Math.abs(point.x - box.x) <= TOUCH || Math.abs(point.x - right) <= TOUCH
  const isOnTopOrBottom =
    Math.abs(point.y - box.y) <= TOUCH || Math.abs(point.y - bottom) <= TOUCH

  return isWithin && (isOnSide || isOnTopOrBottom)
}
