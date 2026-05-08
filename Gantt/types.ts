export interface Assignment {
  uuid: string;
  id: string;
  name: string;
  start: string;
  end: string;
  allocation: number;
  car: boolean;
  tariff: string;
}

export interface GanttChartProps {
  employeeName: string;
  assignments: Assignment[];
  startDate: string;
  endDate: string;
  darkMode: boolean;
  onChange: (updated: Assignment[]) => void;
  onBarClick: (assignmentId: string) => void;
}
