export type Task = {
  id: string;
  habit_id?: string;
  due_date?: string;
  title: string;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  position: number;
};
export type Effect = "strike" | "instant" | "fade" | "fire" | "explosion";
export type Change = "complete" | "restore" | "up" | "down" | "edit" | "delete";
