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
  const rowHeight = 52; // un poco más alto para mejor alineación
  const yearHeight = 24;
  const monthHeight = 22;
  const dayHeaderHeight = 24;
  const headerHeight = yearHeight + monthHeight + dayHeaderHeight;
  const panelMaxWidth = 1200;

  const barHeight = Math.round(rowHeight * 0.55);
  const barYOffset = Math.round((rowHeight - barHeight) / 2) - 3; // leve subida visual

  const svgRef = React.useRef<SVGSVGElement | null>(null);
  const [localAssignments, setLocalAssignments] = React.useState(assignments);
  const [draggingTask, setDraggingTask] = React.useState<{
    index: number;
    type: "move" | "resize";
    startX: number;
    origStart: string;
    origEnd: string;
  } | null>(null);

  const [tooltip, setTooltip] = React.useState<{
    visible: boolean;
    x: number;
    y: number;
    content: string;
  }>({ visible: false, x: 0, y: 0, content: "" });

  React.useEffect(() => {
    setLocalAssignments(assignments);
  }, [assignments]);

  // Generar días
  const days = React.useMemo(() => {
    const arr: Date[] = [];
    let cur = parseDate(startDate);
    const last = parseDate(endDate);
    while (cur <= last) {
      arr.push(new Date(cur));
      cur.setDate(cur.getDate() + 1);
    }
    return arr;
  }, [startDate, endDate]);

  const totalDays = days.length;

  const getX = (dateStr: string) => {
    const s = parseDate(startDate);
    const d = parseDate(dateStr);
    const diffDays = Math.round((d.getTime() - s.getTime()) / (1000 * 60 * 60 * 24));
    return diffDays * dayWidth;
  };

  // Cabeceras
  const months = React.useMemo(() => {
    const map: { [key: string]: { startX: number; width: number } } = {};
    days.forEach((d, idx) => {
      const key = `${d.getFullYear()}-${d.getMonth()}`;
      if (!map[key]) map[key] = { startX: idx * dayWidth, width: dayWidth };
      else map[key].width += dayWidth;
    });
    return Object.entries(map).map(([month, info]) => {
      const [y, m] = month.split("-");
      return { year: Number(y), month: Number(m), ...info };
    });
  }, [days]);

  const years = React.useMemo(() => {
    const map: { [year: number]: { startX: number; width: number } } = {};
    days.forEach((d, idx) => {
      const y = d.getFullYear();
      if (!map[y]) map[y] = { startX: idx * dayWidth, width: dayWidth };
      else map[y].width += dayWidth;
    });
    return Object.entries(map).map(([year, info]) => ({ year: Number(year), ...info }));
  }, [days]);

  const getColor = (allocation: number) => {
    if (allocation < 50) return "#4caf50";
    if (allocation < 80) return "#ffb300";
    return "#f44336";
  };

  // Hoy
  const today = new Date();
  const todayX =
    today >= parseDate(startDate) && today <= parseDate(endDate)
      ? getX(formatDateISO(today)) + dayWidth / 2
      : null;

  // Drag & drop
  const handleMouseDown = (index: number, e: React.MouseEvent, type: "move" | "resize") => {
    e.preventDefault();
    if (!svgRef.current) return;
    const pt = svgRef.current.createSVGPoint();
    pt.x = e.clientX;
    const cursorPt = pt.matrixTransform(svgRef.current.getScreenCTM()?.inverse());
    setDraggingTask({
      index,
      type,
      startX: cursorPt.x,
      origStart: localAssignments[index].start,
      origEnd: localAssignments[index].end
    });
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!svgRef.current) return;

    const pt = svgRef.current.createSVGPoint();
    pt.x = e.clientX;
    const cursorPt = pt.matrixTransform(svgRef.current.getScreenCTM()?.inverse());

    if (draggingTask) {
      const dx = cursorPt.x - draggingTask.startX;
      const deltaDays = Math.round(dx / dayWidth);
      if (deltaDays === 0) return;

      const updated = [...localAssignments];
      const t = updated[draggingTask.index];
      const start = parseDate(draggingTask.origStart);
      const end = parseDate(draggingTask.origEnd);

      if (draggingTask.type === "move") {
        start.setDate(start.getDate() + deltaDays);
        end.setDate(end.getDate() + deltaDays);
      } else {
        end.setDate(end.getDate() + deltaDays);
      }

      updated[draggingTask.index] = {
        ...t,
        start: formatDateISO(start),
        end: formatDateISO(end)
      };
      setLocalAssignments(updated);
      return;
    }

    // Tooltip
    const rect = (e.target as SVGRectElement).getBoundingClientRect?.();
    if (rect && (e.target as SVGRectElement).classList.contains("gantt-task-bar")) {
      const name = (e.target as any).getAttribute("data-name");
      const start = (e.target as any).getAttribute("data-start");
      const end = (e.target as any).getAttribute("data-end");
      const alloc = (e.target as any).getAttribute("data-allocation");
      setTooltip({
        visible: true,
        x: e.clientX + 12,
        y: e.clientY + 8,
        content: `${name}\n${start} → ${end}\n${alloc}%`
      });
    } else {
      setTooltip((t) => ({ ...t, visible: false }));
    }
  };

  const handleMouseUp = () => {
    if (draggingTask) onChange([...localAssignments]);
    setDraggingTask(null);
  };

  return (
    <div
      className="gantt-container"
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
    >
      {/* Panel izquierdo */}
      <div className="gantt-left-panel">
        <div className="gantt-left-header">{employeeName}</div>
        {localAssignments.map((a) => (
          <div key={a.id} className="gantt-left-row" style={{ height: rowHeight }}>
            {a.name}
          </div>
        ))}
      </div>

      {/* Panel derecho */}
      <div className="gantt-right-panel" style={{ maxWidth: panelMaxWidth }}>
        <div className="gantt-scroll-container">
          <svg
            ref={svgRef}
            width={totalDays * dayWidth}
            height={localAssignments.length * rowHeight + headerHeight}
          >
            {/* Años */}
            {years.map((y, i) => (
              <g key={`year-${i}`}>
                <rect x={y.startX} y={0} width={y.width} height={yearHeight} fill="#e9ecef" />
                <text
                  x={y.startX + y.width / 2}
                  y={16}
                  textAnchor="middle"
                  className="gantt-year-label"
                >
                  {y.year}
                </text>
              </g>
            ))}

            {/* Meses */}
            {months.map((m, i) => (
              <g key={`month-${i}`}>
                <rect
                  x={m.startX}
                  y={yearHeight}
                  width={m.width}
                  height={monthHeight}
                  fill={i % 2 === 0 ? "#fbfcfd" : "#f3f5f6"}
                />
                <text
                  x={m.startX + m.width / 2}
                  y={yearHeight + 16}
                  textAnchor="middle"
                  className="gantt-month-label"
                >
                  {new Date(m.year, m.month).toLocaleString("es-ES", { month: "short" })}
                </text>
              </g>
            ))}

            {/* Días */}
            {days.map((d, i) => (
              <g key={`day-${i}`}>
                <line
                  className="grid-line"
                  x1={i * dayWidth}
                  y1={headerHeight}
                  x2={i * dayWidth}
                  y2={headerHeight + localAssignments.length * rowHeight}
                />
                <text
                  x={i * dayWidth + dayWidth / 2}
                  y={yearHeight + monthHeight + 18}
                  textAnchor="middle"
                  className="gantt-day-label"
                >
                  {d.getDate()}
                </text>
              </g>
            ))}

            {/* Línea de hoy */}
            {todayX && (
              <g>
                <line
                  x1={todayX}
                  y1={0}
                  x2={todayX}
                  y2={headerHeight + localAssignments.length * rowHeight}
                  stroke="#e53935"
                  strokeWidth={2}
                  strokeDasharray="4 2"
                />
                <text
                  x={todayX + 5}
                  y={12}
                  fill="#e53935"
                  fontSize={10}
                  fontWeight={600}
                  textAnchor="start"
                >
                  Hoy
                </text>
              </g>
            )}

            {/* Tareas */}
            {localAssignments.map((task, index) => {
              const x = getX(task.start);
              const width = getX(task.end) - x + dayWidth;
              const y = headerHeight + index * rowHeight;
              const color = getColor(task.allocation);

              return (
                <g key={task.id} transform={`translate(0, ${y})`}>
                  <rect
                    x={0}
                    y={0}
                    width={totalDays * dayWidth}
                    height={rowHeight}
                    fill={index % 2 === 0 ? "#ffffff" : "#fafafa"}
                  />
                  <rect
                    x={x}
                    y={barYOffset}
                    width={width}
                    height={barHeight}
                    rx={6}
                    ry={6}
                    className="gantt-task-bar"
                    style={{ fill: color }}
                    data-name={task.name}
                    data-start={task.start}
                    data-end={task.end}
                    data-allocation={task.allocation}
                    onMouseDown={(e) => handleMouseDown(index, e, "move")}
                  />
                  <rect
                    x={x + width - 8}
                    y={barYOffset}
                    width={8}
                    height={barHeight}
                    className="gantt-task-resize"
                    onMouseDown={(e) => handleMouseDown(index, e, "resize")}
                  />
                </g>
              );
            })}
          </svg>

          {/* Tooltip flotante */}
          {tooltip.visible && (
            <div
              className="gantt-tooltip"
              style={{ top: tooltip.y, left: tooltip.x }}
              dangerouslySetInnerHTML={{ __html: tooltip.content.replace(/\n/g, "<br/>") }}
            />
          )}
        </div>
      </div>
    </div>
  );
};
