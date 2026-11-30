ALTER TABLE recipes ADD COLUMN search tsvector GENERATED ALWAYS AS (
  setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
  setweight(to_tsvector('simple',  coalesce(title, '')), 'A') ||
  setweight(to_tsvector('english', jsonb_path_query_array(ingredient_groups, '$[*].ingredients[*].name')), 'B') ||
  setweight(to_tsvector('simple',  jsonb_path_query_array(ingredient_groups, '$[*].ingredients[*].name')), 'B')
) STORED;
--> statement-breakpoint
CREATE INDEX recipes_search_idx ON recipes USING GIN (search);
