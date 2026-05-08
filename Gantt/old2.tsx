import * as React from "react";
import { GanttChartProps, Assignment } from "./types";
import "./styles/GanttChart.css";

/* eslint-disable */

const parseDate = (iso: string): Date => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
};

const formatDateISO = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate()
  ).padStart(2, "0")}`;

export const GanttChart: React.FC<GanttChartProps> = ({
  employeeName,
  assignments,
  startDate,
  endDate,
  onChange
}) => {
  const dayWidth = 30;
  const rowHeight = 52;
  const yearHeight = 24;
  const monthHeight = 22;
  const dayHeaderHeight = 24;
  const headerHeight = yearHeight + monthHeight + dayHeaderHeight;
  const leftPanelWidth = 240;
  const panelMaxWidth = 1200;

  const [localAssignments, setLocalAssignments] = React.useState<Assignment[]>(assignments);
  const localRef = React.useRef(assignments);

  React.useEffect(() => {
    setLocalAssignments(assignments);
    localRef.current = assignments;
  }, [assignments]);

  // Agrupar por ID
  const groupedByID = React.useMemo(() => {
    const groups: { [id: string]: { name: string; tasks: (Assignment & { originalIndex: number })[] } } = {};
    localAssignments.forEach((task, idx) => {
      if (!groups[task.id]) {
        groups[task.id] = { name: task.name, tasks: [] };
      }
      groups[task.id].tasks.push({ ...task, originalIndex: idx });
    });

    // fusionar visualmente tareas que se solapan
    const mergedGroups = Object.entries(groups).map(([id, data]) => {
      const sorted = [...data.tasks].sort((a, b) => parseDate(a.start).getTime() - parseDate(b.start).getTime());
      const merged: (Assignment & { originalIndexes: number[] })[] = [];
      let current = { ...sorted[0], originalIndexes: [sorted[0].originalIndex] };
      for (let i = 1; i < sorted.length; i++) {
        const next = sorted[i];
        const currentEnd = parseDate(current.end);
        const nextStart = parseDate(next.start);
        // si se tocan o solapan (un día de diferencia o menos)
        if (nextStart.getTime() - currentEnd.getTime() <= 24 * 60 * 60 * 1000) {
          if (parseDate(next.end) > currentEnd) current.end = next.end;
          current.allocation = Math.max(current.allocation, next.allocation);
          current.originalIndexes.push(next.originalIndex);
        } else {
          merged.push(current);
          current = { ...next, originalIndexes: [next.originalIndex] };
        }
      }
      merged.push(current);
      return { id, name: data.name, tasks: merged };
    });

    return mergedGroups;
  }, [localAssignments]);

  // fechas y cabeceras
  const days = React.useMemo(() => {
    const arr: Date[] = [];
    const cur = parseDate(startDate);
    const last = parseDate(endDate);
    while (cur <= last) {
      arr.push(new Date(cur));
      cur.setDate(cur.getDate() + 1);
    }
    return arr;
  }, [startDate, endDate]);

  const totalDays = days.length;
  const timelineWidth = totalDays * dayWidth;

  const months = React.useMemo(() => {
    const map: { [key: string]: { startIndex: number; widthDays: number } } = {};
    days.forEach((d, idx) => {
      const key = `${d.getFullYear()}-${d.getMonth()}`;
      if (!map[key]) map[key] = { startIndex: idx, widthDays: 1 };
      else map[key].widthDays += 1;
    });
    return Object.entries(map).map(([k, v]) => {
      const [y, m] = k.split("-");
      return { year: Number(y), month: Number(m), startIndex: v.startIndex, widthDays: v.widthDays };
    });
  }, [days]);

  const years = React.useMemo(() => {
    const map: { [y: number]: { startIndex: number; widthDays: number } } = {};
    days.forEach((d, idx) => {
      const y = d.getFullYear();
      if (!map[y]) map[y] = { startIndex: idx, widthDays: 1 };
      else map[y].widthDays += 1;
    });
    return Object.entries(map).map(([y, v]) => ({ year: Number(y), startIndex: v.startIndex, widthDays: v.widthDays }));
  }, [days]);

  const getX = (dateStr: string) => {
    const s = parseDate(startDate);
    const d = parseDate(dateStr);
    const diffDays = Math.round((d.getTime() - s.getTime()) / (1000 * 60 * 60 * 24));
    return diffDays * dayWidth;
  };

  const getColor = (allocation: number) => {
    if (allocation < 50) return "#4caf50";
    if (allocation < 80) return "#ffb300";
    return "#f44336";
  };

  const [tooltip, setTooltip] = React.useState<{ visible: boolean; x: number; y: number; html: string }>({
    visible: false,
    x: 0,
    y: 0,
    html: ""
  });

  const dragRef = React.useRef<{
    indexes: number[];
    type: "move" | "resize";
    startClientX: number;
    startX_in_timeline: number;
    origStart: string;
    origEnd: string;
  } | null>(null);

  const onPointerDownBar = (indexes: number[], e: React.PointerEvent, type: "move" | "resize") => {
    e.preventDefault();
    e.stopPropagation();

    const scrollContainer = (e.currentTarget as HTMLElement).closest(".gantt-right-panel") as HTMLElement;
    const timelineEl = scrollContainer?.querySelector(".gantt-scroll-inner") as HTMLElement;
    const bounding = timelineEl?.getBoundingClientRect();
    const clientX = (e as any).clientX;
    const relativeX = bounding ? clientX - bounding.left + (scrollContainer?.scrollLeft || 0) : clientX;

    // usar la primera tarea para referencia
    const first = localRef.current[indexes[0]];

    dragRef.current = {
      indexes,
      type,
      startClientX: clientX,
      startX_in_timeline: relativeX,
      origStart: first.start,
      origEnd: first.end
    };

    const moveHandler = (ev: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;

      const clientX2 = ev.clientX;
      const relX2 = bounding ? clientX2 - bounding.left + (scrollContainer?.scrollLeft || 0) : clientX2;
      const dx = relX2 - d.startX_in_timeline;
      const deltaDays = Math.round(dx / dayWidth);

      if (deltaDays === 0) return;

      const updated = [...localRef.current];

      d.indexes.forEach((i) => {
        const t = { ...updated[i] };
        const s = parseDate(d.origStart);
        const eDate = parseDate(d.origEnd);

        if (d.type === "move") {
          s.setDate(s.getDate() + deltaDays);
          eDate.setDate(eDate.getDate() + deltaDays);
        } else {
          eDate.setDate(eDate.getDate() + deltaDays);
        }

        t.start = formatDateISO(s);
        t.end = formatDateISO(eDate);
        updated[i] = t;
      });

      setLocalAssignments(updated);
      localRef.current = updated;
    };

    const upHandler = () => {
      window.removeEventListener("pointermove", moveHandler);
      window.removeEventListener("pointerup", upHandler);
      dragRef.current = null;
      if (onChange) onChange(localRef.current);
    };

    window.addEventListener("pointermove", moveHandler);
    window.addEventListener("pointerup", upHandler);
  };

  const onBarEnter = (task: Assignment, e: React.MouseEvent) => {
    setTooltip({
      visible: true,
      x: e.clientX + 12,
      y: e.clientY + 8,
      html: `${task.name}<br/>${task.start} → ${task.end}<br/>${task.allocation}%`
    });
  };
  const onBarLeave = () => setTooltip((t) => ({ ...t, visible: false }));

  return (
    <div className="gantt-root">
      <div className="gantt-left-panel" style={{ width: leftPanelWidth }}>
        <div className="gantt-left-header" style={{ height: headerHeight }}>
          {employeeName}
        </div>
        {groupedByID.map((group) => (
          <div key={group.id} className="gantt-left-row" style={{ height: rowHeight }}>
            {group.name}
          </div>
        ))}
      </div>

      <div className="gantt-right-panel" style={{ maxWidth: panelMaxWidth }}>
        <div className="gantt-scroll">
          <div className="gantt-scroll-inner" style={{ width: timelineWidth, minWidth: timelineWidth }}>
            <div className="gantt-header-years" style={{ height: yearHeight }}>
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

            <div className="gantt-body-inner" style={{ top: headerHeight }}>
              {groupedByID.map((group, groupIndex) => {
                const y = groupIndex * rowHeight;

                return (
                  <div key={group.id} className="gantt-row" style={{ top: y, height: rowHeight }}>
                    <div className="gantt-row-bg" />
                    {group.tasks.map((task) => {
                      const x = getX(task.start);
                      const width = getX(task.end) - x + dayWidth;
                      const color = getColor(task.allocation);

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
                            marginRight: "2px"
                          }}
                          onPointerDown={(e) => onPointerDownBar(task.originalIndexes, e, "move")}
                          onMouseEnter={(e) => onBarEnter(task, e)}
                          onMouseLeave={onBarLeave}
                        >
                          <div
                            className="gantt-resize-handle"
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              onPointerDownBar(task.originalIndexes, e, "resize");
                            }}
                            title="Resize"
                          />
                          <div className="gantt-bar-label">
                            {task.name} ({task.allocation}%)
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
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
    </div>
  );
};
