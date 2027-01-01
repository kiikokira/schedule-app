import type { BoardLanguage } from '../hooks/useLanguageCycle'
import type { FlightDirection } from '../types/flight'
import { getBoardLabels } from '../utils/labels'

export type RouteFilter = 'all' | 'domestic' | 'international'

export interface BoardFiltersProps {
  language: BoardLanguage
  direction: FlightDirection
  onDirectionChange: (direction: FlightDirection) => void
  routeFilter: RouteFilter
  onRouteFilterChange: (routeFilter: RouteFilter) => void
  searchText: string
  onSearchTextChange: (text: string) => void
}

const ROUTE_OPTIONS: ReadonlyArray<RouteFilter> = [
  'all',
  'domestic',
  'international',
]

export function BoardFilters({
  language,
  direction,
  onDirectionChange,
  routeFilter,
  onRouteFilterChange,
  searchText,
  onSearchTextChange,
}: BoardFiltersProps) {
  const labels = getBoardLabels(language).filters

  return (
    <section className="fb-filters" aria-label={labels.regionAria}>
      <div
        className="fb-direction-toggle"
        role="group"
        aria-label={labels.directionGroupAria}
      >
        <button
          type="button"
          className={`fb-toggle-button${direction === 'departure' ? ' is-active' : ''}`}
          data-testid="direction-departure"
          aria-pressed={direction === 'departure'}
          onClick={() => onDirectionChange('departure')}
        >
          <span
            key={language}
            className={`fb-toggle-label fb-toggle-${language} fb-lang-fade`}
          >
            {labels.directions.departure}
          </span>
        </button>
        <button
          type="button"
          className={`fb-toggle-button${direction === 'arrival' ? ' is-active' : ''}`}
          data-testid="direction-arrival"
          aria-pressed={direction === 'arrival'}
          onClick={() => onDirectionChange('arrival')}
        >
          <span
            key={language}
            className={`fb-toggle-label fb-toggle-${language} fb-lang-fade`}
          >
            {labels.directions.arrival}
          </span>
        </button>
      </div>

      <div
        className="fb-route-filter"
        role="group"
        aria-label={labels.routeGroupAria}
      >
        {ROUTE_OPTIONS.map((option) => {
          const active = routeFilter === option
          return (
            <button
              key={option}
              type="button"
              className={`fb-filter-button${active ? ' is-active' : ''}`}
              data-testid={`filter-${option}`}
              aria-pressed={active}
              onClick={() => onRouteFilterChange(option)}
            >
              <span
                key={language}
                className={`fb-filter-label fb-filter-${language} fb-lang-fade`}
              >
                {labels.routes[option]}
              </span>
            </button>
          )
        })}
      </div>

      <div className="fb-search">
        <label className="fb-search-label" htmlFor="fb-search-input">
          <span key={language} className="fb-lang-fade">
            {labels.searchLabel}
          </span>
        </label>
        <input
          id="fb-search-input"
          className="fb-search-input"
          data-testid="search-input"
          type="search"
          value={searchText}
          placeholder={labels.searchPlaceholder}
          autoComplete="off"
          onChange={(event) => onSearchTextChange(event.target.value)}
        />
        {searchText ? (
          <button
            type="button"
            className="fb-search-clear"
            data-testid="search-clear"
            aria-label={labels.searchClearAria}
            onClick={() => onSearchTextChange('')}
          >
            ×
          </button>
        ) : null}
      </div>
    </section>
  )
}

export default BoardFilters
