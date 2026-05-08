import * as React from "react"
import type { GanttChartProps, Assignment } from "./types"
import "./styles/GanttChart.css"

/* eslint-disable */

const parseDate = (iso: string): Date => {
  const [y, m, d] = iso.split("-").map(Number)
  return new Date(y, m - 1, d)
}

const formatDateISO = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`

export const GanttChart: React.FC<GanttChartProps> = ({
  employeeName,
  assignments,
  startDate,
  endDate,
  darkMode,
  onChange,
  onBarClick,
}) => {
  const dayWidth = 30
  const rowHeight = 52
  const yearHeight = 24
  const monthHeight = 24
  const dayHeaderHeight = 24
  const headerHeight = yearHeight + monthHeight + dayHeaderHeight
  const leftPanelWidth = 240
  const panelMaxWidth = 1200

  const [localAssignments, setLocalAssignments] = React.useState<Assignment[]>(assignments)
  const localRef = React.useRef(assignments)

  React.useEffect(() => {
    setLocalAssignments(assignments)
    localRef.current = assignments
  }, [assignments])

  const toTs = (iso: string) => parseDate(iso).getTime()
  const rangesOverlap = (aStart: string, aEnd: string, bStart: string, bEnd: string) => {
    const aS = toTs(aStart)
    const aE = toTs(aEnd)
    const bS = toTs(bStart)
    const bE = toTs(bEnd)
    return aS <= bE && aE >= bS
  }
  const oneDayMs = 24 * 60 * 60 * 1000

  const groupedByID = React.useMemo(() => {
    const groups: { [id: string]: { name: string; tasks: (Assignment & { originalIndex: number })[] } } = {}
    localAssignments.forEach((task, idx) => {
      if (!groups[task.id]) {
        groups[task.id] = { name: task.name, tasks: [] }
      }
      groups[task.id].tasks.push({ ...task, originalIndex: idx })
    })

    const mergedGroups = Object.entries(groups).map(([id, data]) => {
      const sorted = [...data.tasks].sort((a, b) => parseDate(a.start).getTime() - parseDate(b.start).getTime())
      const merged: (Assignment & { originalIndexes: number[] })[] = []
      let current = { ...sorted[0], originalIndexes: [sorted[0].originalIndex] }

      for (let i = 1; i < sorted.length; i++) {
        const next = sorted[i]
        const currentEnd = parseDate(current.end)
        const nextStart = parseDate(next.start)

        const diffDays = (nextStart.getTime() - currentEnd.getTime()) / (24 * 60 * 60 * 1000)

        const canMerge = diffDays <= 0 && current.allocation === next.allocation

        if (canMerge) {
          if (parseDate(next.end) > currentEnd) current.end = next.end
          current.originalIndexes.push(next.originalIndex)
        } else {
          merged.push(current)
          current = { ...next, originalIndexes: [next.originalIndex] }
        }
      }

      merged.push(current)
      return { id, name: data.name, tasks: merged }
    })

    return mergedGroups
  }, [localAssignments])

  const days = React.useMemo(() => {
    const arr: Date[] = []
    const cur = parseDate(startDate)
    const last = parseDate(endDate)
    while (cur <= last) {
      arr.push(new Date(cur))
      cur.setDate(cur.getDate() + 1)
    }
    return arr
  }, [startDate, endDate])

  const totalDays = days.length
  const timelineWidth = totalDays * dayWidth

  const months = React.useMemo(() => {
    const map: { [key: string]: { startIndex: number; widthDays: number } } = {}
    days.forEach((d, idx) => {
      const key = `${d.getFullYear()}-${d.getMonth()}`
      if (!map[key]) map[key] = { startIndex: idx, widthDays: 1 }
      else map[key].widthDays += 1
    })
    return Object.entries(map).map(([k, v]) => {
      const [y, m] = k.split("-")
      return { year: Number(y), month: Number(m), startIndex: v.startIndex, widthDays: v.widthDays }
    })
  }, [days])

  const years = React.useMemo(() => {
    const map: { [y: number]: { startIndex: number; widthDays: number } } = {}
    days.forEach((d, idx) => {
      const y = d.getFullYear()
      if (!map[y]) map[y] = { startIndex: idx, widthDays: 1 }
      else map[y].widthDays += 1
    })
    return Object.entries(map).map(([y, v]) => ({ year: Number(y), startIndex: v.startIndex, widthDays: v.widthDays }))
  }, [days])

  const getX = (dateStr: string) => {
    const s = parseDate(startDate)
    const d = parseDate(dateStr)
    const diffDays = Math.round((d.getTime() - s.getTime()) / (1000 * 60 * 60 * 24))
    return diffDays * dayWidth
  }

  const getColor = (allocation: number) => {
    if (allocation < 50) return "#4caf50"
    if (allocation < 80) return "#ffb300"
    return "#f44336"
  }

  const [tooltip, setTooltip] = React.useState<{ visible: boolean; x: number; y: number; html: string }>({
    visible: false,
    x: 0,
    y: 0,
    html: "",
  })

  const dragRef = React.useRef<{
    indexes: number[]
    type: "move" | "resize"
    startClientX: number
    startX_in_timeline: number
    origStart: string
    origEnd: string
  } | null>(null)

  const scrollRef = React.useRef<HTMLDivElement>(null)

  const wouldConflictWithDifferentAllocation = (
    proposed: Assignment,
    all: Assignment[],
    movingIndexesSet: Set<number>,
  ) => {
    for (let k = 0; k < all.length; k++) {
      if (movingIndexesSet.has(k)) continue
      const other = all[k]
      if (other.id !== proposed.id) continue
      if (
        other.allocation !== proposed.allocation &&
        rangesOverlap(proposed.start, proposed.end, other.start, other.end)
      ) {
        return true
      }
    }
    return false
  }

  const onPointerDownBar = (indexes: number[], e: React.PointerEvent, type: "move" | "resize", taskId?: string) => {
    e.preventDefault()
    e.stopPropagation()

    const scrollContainer = scrollRef.current
    const timelineEl = scrollContainer?.querySelector(".gantt-timeline-inner") as HTMLElement
    const bounding = timelineEl?.getBoundingClientRect()
    const clientX = (e as any).clientX
    const clientY = (e as any).clientY
    const relativeX = bounding ? clientX - bounding.left + (scrollContainer?.scrollLeft || 0) : clientX

    const first = localRef.current[indexes[0]]
    let didDrag = false

    dragRef.current = {
      indexes,
      type,
      startClientX: clientX,
      startX_in_timeline: relativeX,
      origStart: first.start,
      origEnd: first.end,
    }

    const moveHandler = (ev: PointerEvent) => {
      const d = dragRef.current
      if (!d) return

      // Detect if user actually dragged beyond 3px threshold
      const dxAbs = Math.abs(ev.clientX - clientX)
      const dyAbs = Math.abs(ev.clientY - clientY)
      if (dxAbs > 3 || dyAbs > 3) didDrag = true

      const clientX2 = ev.clientX
      const relX2 = bounding ? clientX2 - bounding.left + (scrollContainer?.scrollLeft || 0) : clientX2
      const dx = relX2 - d.startX_in_timeline
      const deltaDays = Math.round(dx / dayWidth)

      if (deltaDays === 0) return

      const updated = [...localRef.current]

      const movingSet = new Set<number>(d.indexes)

      d.indexes.forEach((i) => {
        const t = { ...updated[i] }
        const s = parseDate(d.origStart)
        const eDate = parseDate(d.origEnd)

        if (d.type === "move") {
          s.setDate(s.getDate() + deltaDays)
          eDate.setDate(eDate.getDate() + deltaDays)
        } else {
          eDate.setDate(eDate.getDate() + deltaDays)
        }

        t.start = formatDateISO(s)
        t.end = formatDateISO(eDate)

        const conflict = wouldConflictWithDifferentAllocation(t, updated, movingSet)
        if (!conflict) {
          updated[i] = t
        }
      })

      setLocalAssignments(updated)
      localRef.current = updated
    }

    const upHandler = () => {
      window.removeEventListener("pointermove", moveHandler)
      window.removeEventListener("pointerup", upHandler)
      dragRef.current = null

      if (!didDrag && taskId && onBarClick) {
        // It was a click, not a drag
        onBarClick(taskId)
      } else {
        if (onChange) onChange(localRef.current)
      }
    }

    window.addEventListener("pointermove", moveHandler)
    window.addEventListener("pointerup", upHandler)
  }

  const onBarEnter = (task: Assignment, e: React.MouseEvent) => {
    const carLabel = task.car ? "Carga a CAR" : "No carga a CAR"
    setTooltip({
      visible: true,
      x: e.clientX + 12,
      y: e.clientY + 8,
      html: `${task.name}<br/>${task.start} → ${task.end}<br/>${task.allocation}%<br/>${carLabel}<br/>Tarifa: ${task.tariff || "—"}`,
    })
  }
  const onBarLeave = () => setTooltip((t) => ({ ...t, visible: false }))

  const bodyHeight = groupedByID.length * rowHeight

  // Auto-scroll horizontally to today on mount
  React.useEffect(() => {
    if (scrollRef.current) {
      const today = new Date()
      const todayISO = formatDateISO(today)
      const todayX = getX(todayISO)
      const containerWidth = scrollRef.current.clientWidth
      // Center today in the visible area, offset by leftPanelWidth since it's inside the scroll
      scrollRef.current.scrollLeft = Math.max(0, todayX - containerWidth / 2 + leftPanelWidth)
    }
  }, [startDate, endDate])

  return (
    <div className="gantt-root" data-theme={darkMode ? "dark" : "light"}>
      {/* ── FIXED HEADER ROW ── */}
      <div className="gantt-header-row" style={{ display: "flex", height: headerHeight, flexShrink: 0 }}>
        {/* Left corner: employee name */}
        <div
          className="gantt-left-header"
          style={{ width: leftPanelWidth, minWidth: leftPanelWidth, height: headerHeight }}
        >
          {employeeName}
        </div>

        {/* Right header: this mirrors the horizontal scroll of the body */}
        <div
          className="gantt-header-scroll"
          style={{ flex: 1, overflow: "hidden", position: "relative" }}
        >
          <div
            className="gantt-header-scroll-inner"
            style={{ width: timelineWidth, minWidth: timelineWidth, position: "relative", height: headerHeight }}
          >
            <div className="gantt-header-years" style={{ height: yearHeight, top: 0 }}>
              {years.map((y, i) => (
                <div
                  key={i}
                  className="gantt-header-year"
                  style={{ left: y.startIndex * dayWidth, width: y.widthDays * dayWidth }}
                >
                  {y.year}
                </div>
              ))}
            </div>

            <div className="gantt-header-months" style={{ top: yearHeight, height: monthHeight }}>
              {months.map((m, i) => (
                <div
                  key={i}
                  className="gantt-header-month"
                  style={{ left: m.startIndex * dayWidth, width: m.widthDays * dayWidth }}
                >
                  {new Date(m.year, m.month).toLocaleString("es-ES", { month: "short" })}
                </div>
              ))}
            </div>

            <div className="gantt-header-days" style={{ top: yearHeight + monthHeight, height: dayHeaderHeight }}>
              {days.map((d, i) => (
                <div key={i} className="gantt-header-day" style={{ left: i * dayWidth, width: dayWidth }}>
                  {d.getDate()}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* ── SCROLLABLE BODY (both axes) ── */}
      <div
        ref={scrollRef}
        className="gantt-body-scroll"
        style={{ flex: 1, overflow: "auto" }}
        onScroll={(e) => {
          // Sync the header horizontal scroll
          const headerScroll = (e.currentTarget as HTMLElement)
            .closest(".gantt-root")
            ?.querySelector(".gantt-header-scroll") as HTMLElement
          if (headerScroll) {
            headerScroll.scrollLeft = e.currentTarget.scrollLeft
          }
        }}
      >
        <div
          className="gantt-body-content"
          style={{
            display: "flex",
            width: leftPanelWidth + timelineWidth,
            minWidth: leftPanelWidth + timelineWidth,
            height: bodyHeight,
            minHeight: bodyHeight,
          }}
        >
          {/* Left column: project rows (pinned via sticky) */}
          <div
            className="gantt-left-column"
            style={{
              width: leftPanelWidth,
              minWidth: leftPanelWidth,
              position: "sticky",
              left: 0,
              zIndex: 10,
              background: "var(--gantt-left-bg)",
            }}
          >
            {groupedByID.map((group, i) => (
              <div
                key={group.id}
                className={`gantt-left-row ${i % 2 === 0 ? "gantt-left-row-even" : "gantt-left-row-odd"}`}
                style={{ height: rowHeight }}
              >
                {group.name}
              </div>
            ))}
          </div>

          {/* Right column: timeline bars */}
          <div
            className="gantt-timeline-inner"
            style={{ width: timelineWidth, minWidth: timelineWidth, position: "relative", height: bodyHeight }}
          >
            <div className="gantt-grid-lines" style={{ height: bodyHeight }}>
              {days.map((d, i) => (
                <div
                  key={i}
                  className="gantt-grid-line-vertical"
                  style={{ left: i * dayWidth, height: "100%" }}
                />
              ))}
            </div>

            {groupedByID.map((group, groupIndex) => {
              const y = groupIndex * rowHeight

              return (
                <div key={group.id} className="gantt-row" style={{ top: y, height: rowHeight }}>
                  <div className={`gantt-row-bg ${groupIndex % 2 === 0 ? "gantt-row-even" : "gantt-row-odd"}`} />
                  {group.tasks.map((task) => {
                    const x = getX(task.start)
                    const width = getX(task.end) - x + dayWidth
                    const color = getColor(task.allocation)

                    return (
                      <div
                        key={task.originalIndexes.join("-")}
                        className="gantt-bar"
                        style={{
                          left: x,
                          width,
                          top: (rowHeight - rowHeight * 0.55) / 2,
                          height: Math.round(rowHeight * 0.55),
                          background: color,
                          marginRight: "2px",
                        }}
                        onPointerDown={(e) => onPointerDownBar(task.originalIndexes, e, "move", task.uuid)}
                        onMouseEnter={(e) => onBarEnter(task, e)}
                        onMouseLeave={onBarLeave}
                      >
                        <div
                          className="gantt-resize-handle"
                          onPointerDown={(e) => {
                            e.stopPropagation()
                            onPointerDownBar(task.originalIndexes, e, "resize")
                          }}
                          title="Resize"
                        />
                        <div className="gantt-bar-label">
                          {task.name} ({task.allocation}%) · {task.car ? "Carga a CAR" : "No carga a CAR"} · {task.tariff || "—"}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {tooltip.visible && (
        <div
          className="gantt-tooltip"
          style={{ left: tooltip.x, top: tooltip.y }}
          dangerouslySetInnerHTML={{ __html: tooltip.html }}
        />
      )}
    </div>
  )
}
