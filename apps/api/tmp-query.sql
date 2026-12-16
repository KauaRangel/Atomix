SELECT name, "tmdbId", "identifyStatus", "contentType", left("logoUrl", 100) as logo
FROM "IptvEntry"
WHERE name ILIKE '%charmed%' OR name ILIKE '%dengue%'
   OR "groupTitle" ILIKE '%charmed%' OR "groupTitle" ILIKE '%dengue%'
LIMIT 40;
