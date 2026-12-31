CREATE TABLE habits (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
 title text NOT NULL,
 start_date date NOT NULL,
 zone text NOT NULL,
 rule text NOT NULL,
 amount integer NOT NULL,
 state text NOT NULL CHECK (state IN ('active','paused','archived')),
 through_date date NOT NULL,
 UNIQUE(user_id,id)
);
ALTER TABLE tasks ADD COLUMN habit_id bigint, ADD COLUMN due_date date,
 ADD COLUMN cancelled boolean NOT NULL DEFAULT false,
 ADD CHECK ((habit_id IS NULL) = (due_date IS NULL)),
 ADD FOREIGN KEY(user_id,habit_id) REFERENCES habits(user_id,id) ON DELETE CASCADE;
CREATE UNIQUE INDEX habit_day ON tasks(habit_id,due_date) WHERE habit_id IS NOT NULL;

CREATE VIEW listed_tasks AS
 SELECT t.* FROM tasks t LEFT JOIN habits h ON h.id=t.habit_id
 WHERE t.habit_id IS NULL OR t.completed_at IS NOT NULL
 OR (NOT t.cancelled AND h.state='active' AND t.due_date=(now() AT TIME ZONE h.zone)::date);
