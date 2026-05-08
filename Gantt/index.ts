import { IInputs, IOutputs } from "./generated/ManifestTypes";
import { GanttChart } from "./GanttChart";
import { GanttChartProps, Assignment } from "./types";
import * as React from "react";

/* eslint-disable */

export class Gantt implements ComponentFramework.ReactControl<IInputs, IOutputs> {
    private notifyOutputChanged: () => void;
    private assignments: Assignment[] = [];
    private lastAssignments: Assignment[] = [];
    private deletedAssignments: Assignment[] = [];
    private updatedAssignments: Assignment[] = [];
    private requestUpdateAssignmentId: string = "";

    constructor() { }

    public init(
        context: ComponentFramework.Context<IInputs>,
        notifyOutputChanged: () => void,
        state: ComponentFramework.Dictionary
    ): void {
        this.notifyOutputChanged = notifyOutputChanged;
    }

    public updateView(context: ComponentFramework.Context<IInputs>): React.ReactElement {
        // Leer assignments desde Canvas
        const assignmentsJson = context.parameters.assignmentsInput.raw || "[]";
        this.assignments = JSON.parse(assignmentsJson) as Assignment[];

        const employeeName = context.parameters.employeeName.raw || "Empleado";
        const startDate = context.parameters.startDate.raw || "2024-10-01";
        const endDate = context.parameters.endDate.raw || "2026-12-31";

        const props: GanttChartProps = {
            employeeName,
            assignments: this.assignments,
            startDate: startDate,
            endDate: endDate,
            darkMode: context.parameters.darkMode?.raw || false,
            onChange: (updated: Assignment[]) => {
                this.lastAssignments = this.assignments;
                this.assignments = updated;
                this.requestUpdateAssignmentId = "";
                this.notifyOutputChanged();
            },
            onBarClick: (assignmentId: string) => {
                this.requestUpdateAssignmentId = assignmentId;
                this.notifyOutputChanged();
            }
        };

        return React.createElement(GanttChart, props);
    }

    public getOutputs(): IOutputs {
        // Helpers
        const toTs = (d: string) => {
            const [year, month, day] = d.split('-').map(Number);
            return new Date(year, month - 1, day).getTime(); // local midnight
        };

        const toYMD = (t: number) => {
            const d = new Date(t);
            const y = d.getFullYear();
            const m = String(d.getMonth() + 1).padStart(2, '0');
            const day = String(d.getDate()).padStart(2, '0');
            return `${y}-${m}-${day}`; // sin UTC shift
        };

        // Map para comparaciones con el estado anterior
        const lastMap = new Map(this.lastAssignments.map(a => [a.uuid, a]));

        // Agrupar current assignments por id
        const groupedById: Record<string, any[]> = {};
        for (const a of this.assignments) {
            if (!groupedById[a.id]) groupedById[a.id] = [];
            // clonar para evitar mutaciones directas
            groupedById[a.id].push({ ...a });
        }

        const updatedAssignments: any[] = [];
        const deletedAssignments: any[] = [];
        const normalizedAssignments: any[] = [];

        // Procesar cada grupo (mismo id)
        for (const id in groupedById) {
            const list = groupedById[id];

            // Ordenar por start ascendente
            list.sort((a, b) => toTs(a.start) - toTs(b.start));

            // Recorrer y agrupar solapamientos en "clusters"
            let i = 0;
            while (i < list.length) {
                // Iniciar cluster con el elemento i
                let clusterMembers = [list[i]];
                let clusterStart = toTs(list[i].start);
                let clusterEnd = toTs(list[i].end);
                let j = i + 1;

                // Extender cluster mientras haya solapamiento (inclusive touching)
                while (j < list.length) {
                    const nextStart = toTs(list[j].start);
                    const nextEnd = toTs(list[j].end);

                    // Condición de solapamiento: next.start <= clusterEnd  (inclusive en el borde)
                    if (nextStart <= clusterEnd) {
                        clusterMembers.push(list[j]);
                        // actualizar end del cluster si procede
                        if (nextEnd > clusterEnd) clusterEnd = nextEnd;
                        j++;
                    } else {
                        break;
                    }
                }

                // Si cluster tiene un solo miembro -> no hay merging necesario
                if (clusterMembers.length === 1) {
                    const single = clusterMembers[0];

                    // Detectar update normal (si existía antes y cambió)
                    const last = lastMap.get(single.uuid);
                    const changed = last &&
                        (last.start !== single.start || last.end !== single.end || last.allocation !== single.allocation);

                    if (changed) updatedAssignments.push(single);

                    normalizedAssignments.push(single);
                } else {
                    // Cluster con 2+ miembros -> hay que fusionar en UNO y marcar los demás como deleted
                    // Elegir keeper:
                    // 1) Si hay miembros cuya uuid estaba en lastAssignments -> preferir el que tenga start más temprano entre esos.
                    // 2) Si no, elegir el miembro con start más temprano.
                    let keeper = null;
                    const membersWithLast = clusterMembers.filter(m => lastMap.has(m.uuid));
                    if (membersWithLast.length > 0) {
                        membersWithLast.sort((a, b) => toTs(a.start) - toTs(b.start));
                        keeper = membersWithLast[0];
                    } else {
                        clusterMembers.sort((a, b) => toTs(a.start) - toTs(b.start));
                        keeper = clusterMembers[0];
                    }

                    // Componer merged (start=min clusterStart, end=max clusterEnd)
                    const merged = {
                        ...keeper,
                        start: toYMD(clusterStart),
                        end: toYMD(clusterEnd)
                        // allocation: keeper.allocation // mantengo allocation del keeper
                        // si quieres otra regla (p.e. promediar) cámbialo aquí
                    };

                    // Si merged difiere del keeper actual -> update
                    if (keeper.start !== merged.start || keeper.end !== merged.end) {
                        updatedAssignments.push(merged);
                    }

                    // Marcar todos los demás (excepto keeper) como eliminados
                    for (const m of clusterMembers) {
                        if (m.uuid !== keeper.uuid) {
                            // Evitar duplicados en deleted
                            if (!deletedAssignments.find(d => d.uuid === m.uuid)) {
                                deletedAssignments.push(m);
                            }
                        }
                    }

                    // Añadir el merged al normalized result
                    normalizedAssignments.push(merged);
                }

                // Avanzar i al siguiente no procesado
                i = j;
            }
        }

        // También detectar elementos que existían en lastAssignments pero ya no están en current (borrados explícitos)
        for (const last of this.lastAssignments) {
            const stillExists = this.assignments.find(a => a.uuid === last.uuid);
            if (!stillExists) {
                if (!deletedAssignments.find(d => d.uuid === last.uuid)) {
                    deletedAssignments.push(last);
                }
            }
        }

        // Opcional: si quieres mantener el orden original de filas (por id y start),
        // ya tenemos normalizedAssignments agrupado por id; podemos ordenarlo globalmente por start:
        normalizedAssignments.sort((a, b) => toTs(a.start) - toTs(b.start));

        // Guardar en el estado (si fuera necesario)
        this.updatedAssignments = updatedAssignments;
        this.deletedAssignments = deletedAssignments;

        console.log("Last Assignments:", this.lastAssignments);
        console.log("Actual Assignments (raw):", this.assignments);
        console.log("Normalized Assignments (post-merge):", normalizedAssignments);
        console.log("Updated Assignments:", updatedAssignments);
        console.log("Deleted Assignments:", deletedAssignments);

        return {
            // devuelvo el array "normalizado" como assignmentsOutput para que tu frontend lo pinte correctamente
            assignmentsOutput: JSON.stringify(normalizedAssignments),
            deletedAssignmentsOutput: JSON.stringify(deletedAssignments),
            updatedAssignmentsOutput: JSON.stringify(updatedAssignments),
            requestUpdateAssignmentOutput: this.requestUpdateAssignmentId
        };
    }



    public destroy(): void {
        // No hace falta limpiar ReactDOM, React lo maneja
    }
}


