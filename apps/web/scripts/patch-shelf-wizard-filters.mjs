import fs from "node:fs";
import path from "node:path";

const file = path.resolve(import.meta.dirname, "../src/components/shelf-wizard.tsx");
let source = fs.readFileSync(file, "utf8");
const start = source.indexOf(
  "          {(step === 4 && !isShortMode(draft.mode)) || editingCard ? (",
);
const end = source.indexOf("          {step === 5 ? (");
if (start < 0 || end < 0) {
  console.error("markers not found", { start, end });
  process.exit(1);
}

const replacement = `          {showFilters ? (
            <ShelfFilterPanel
              editingCard={editingCard}
              cardFace={
                editingCard ? (
                  <CollectionCardFace imageUrl={editingCard.imageUrl} format={editingCard.format} />
                ) : null
              }
              filters={filters}
              activeCriteria={activeCriteria}
              matchAll={editingCard ? editingCard.matchAll === true : draft.matchAll}
              facets={facets}
              facetStatus={facetStatus}
              genres={genres}
              genreQuery={genreQuery}
              setGenreQuery={setGenreQuery}
              providerQuery={providerQuery}
              setProviderQuery={setProviderQuery}
              languageQuery={languageQuery}
              setLanguageQuery={setLanguageQuery}
              personQuery={personQuery}
              setPersonQuery={setPersonQuery}
              studioQuery={studioQuery}
              setStudioQuery={setStudioQuery}
              collectionQuery={collectionQuery}
              setCollectionQuery={setCollectionQuery}
              visibleProviders={visibleProviders}
              visiblePeople={visiblePeople}
              visibleCompanies={visibleCompanies}
              visibleCollections={visibleCollections}
              brokenLogos={brokenLogos}
              setBrokenLogos={setBrokenLogos}
              brokenPortraits={brokenPortraits}
              setBrokenPortraits={setBrokenPortraits}
              patchCriteria={patchCriteria}
              patchFilter={patchFilter}
              patchMatchAll={patchMatchAll}
            />
          ) : null}

`;

source = source.slice(0, start) + replacement + source.slice(end);
fs.writeFileSync(file, source);
console.log(`replaced ${end - start} characters`);
