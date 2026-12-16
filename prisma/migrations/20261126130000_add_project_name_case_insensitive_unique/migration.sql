CREATE UNIQUE INDEX "Project_name_lower_key"
ON "Project" (LOWER(TRIM("name")));