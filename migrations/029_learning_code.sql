CREATE TABLE coding_problems (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  difficulty TEXT NOT NULL CHECK(difficulty IN ('easy','medium','hard')),
  status TEXT NOT NULL CHECK(status IN ('draft','published','archived')),
  public_spec TEXT NOT NULL,
  private_spec TEXT NOT NULL,
  updated INTEGER NOT NULL
);
CREATE INDEX coding_problems_library ON coding_problems(status,difficulty,updated);
CREATE TABLE coding_submissions (
  id TEXT PRIMARY KEY,
  problem_id TEXT NOT NULL REFERENCES coding_problems(id),
  learner_id TEXT NOT NULL REFERENCES student_accounts(student_id) ON DELETE CASCADE,
  language TEXT NOT NULL CHECK(language IN ('C','C++','Python')),
  mode TEXT NOT NULL CHECK(mode IN ('run','submit')),
  source TEXT NOT NULL,
  custom_input TEXT NOT NULL,
  status TEXT NOT NULL,
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  broker_id TEXT,
  claim TEXT,
  lease_until INTEGER,
  time_ms INTEGER,
  memory_kb INTEGER,
  diagnostic TEXT
);
CREATE INDEX coding_submissions_learner ON coding_submissions(learner_id,created);
CREATE INDEX coding_submissions_queue ON coding_submissions(status,updated);
CREATE TABLE coding_assignments (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  problem_id TEXT NOT NULL REFERENCES coding_problems(id),
  deadline INTEGER NOT NULL,
  created INTEGER NOT NULL
);
CREATE INDEX coding_assignments_group ON coding_assignments(group_id,deadline);
INSERT INTO coding_problems VALUES ('weather-swing','weather-swing','Weather Swing','easy','published','{"description":"Read two temperatures and print their absolute difference.","inputFormat":"Two space-separated integers.","outputFormat":"One nonnegative integer.","constraints":"Both temperatures are between −100 and 100.","topics":["Arithmetic","Input and Output"],"examples":[{"input":"5 -3\n","output":"8\n"},{"input":"0 0\n","output":"0\n"}],"starter":{"C":"#include <stdio.h>\n\nint main(void) {\n    return 0;\n}\n","C++":"#include <iostream>\n\nint main() {\n    return 0;\n}\n","Python":"def main():\n    pass\n\nif __name__ == \"__main__\":\n    main()\n"},"timeMs":1200,"memoryKb":65536}','{"tests":[{"input":"-100 100\n","output":"200\n"},{"input":"9 12\n","output":"3\n"}],"reference":{}}',0);
INSERT INTO coding_problems VALUES ('battery-check','battery-check','Battery Check','easy','published','{"description":"A sensor sends the number of usable battery units and the number it needs. Print READY if it can start and WAIT otherwise.","inputFormat":"Two integers: available and required.","outputFormat":"Print READY or WAIT on one line.","constraints":"Each value is between 0 and 100000.","topics":["Conditions","Input and Output"],"examples":[{"input":"12 7\n","output":"READY\n"},{"input":"3 5\n","output":"WAIT\n"}],"starter":{"C":"#include <stdio.h>\n\nint main(void) {\n    return 0;\n}\n","C++":"#include <iostream>\n\nint main() {\n    return 0;\n}\n","Python":"def main():\n    pass\n\nif __name__ == \"__main__\":\n    main()\n"},"timeMs":1200,"memoryKb":65536}','{"tests":[{"input":"0 0\n","output":"READY\n"},{"input":"4 4\n","output":"READY\n"},{"input":"0 1\n","output":"WAIT\n"}],"reference":{}}',0);
INSERT INTO coding_problems VALUES ('peak-hour','peak-hour','Peak Hour','medium','published','{"description":"Find the largest reading and report the first hour (1-based) when it occurred.","inputFormat":"The first integer n is followed by n space-separated integers.","outputFormat":"Print the earliest hour and its reading separated by a space.","constraints":"1 ≤ n ≤ 10000. Readings are between −100000 and 100000.","topics":["Arrays","Loops"],"examples":[{"input":"4\n9 12 12 7\n","output":"2 12\n"},{"input":"1\n-3\n","output":"1 -3\n"}],"starter":{"C":"#include <stdio.h>\n\nint main(void) {\n    return 0;\n}\n","C++":"#include <iostream>\n\nint main() {\n    return 0;\n}\n","Python":"def main():\n    pass\n\nif __name__ == \"__main__\":\n    main()\n"},"timeMs":1200,"memoryKb":65536}','{"tests":[{"input":"3\n-5 -6 -7\n","output":"1 -5\n"},{"input":"5\n0 3 4 4 3\n","output":"3 4\n"}],"reference":{}}',0);
