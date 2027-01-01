import type { FlightDirection } from '../types/flight'

export type RouteFilter = 'all' | 'domestic' | 'international'

export interface BoardFiltersProps {
  direction: FlightDirection
  onDirectionChange: (direction: FlightDirection) => void
  routeFilter: RouteFilter
  onRouteFilterChange: (routeFilter: RouteFilter) => void
  searchText: string
  onSearchTextChange: (text: string) => void
}

const ROUTE_OPTIONS: ReadonlyArray<{
  value: RouteFilter
  en: string
  ja: string
}> = [
  { value: 'all', en: 'ALL', ja: 'すべて' },
  { value: 'domestic', en: 'DOMESTIC', ja: '国内線' },
  { value: 'international', en: 'INTERNATIONAL', ja: '国際線' },
]

export function BoardFilters({
  direction,
  onDirectionChange,
  routeFilter,
  onRouteFilterChange,
  searchText,
  onSearchTextChange,
}: BoardFiltersProps) {
  return (
    <section className="fb-filters" aria-label="表示切替と検索">
      <div className="fb-direction-toggle" role="group" aria-label="出発・到着の切替">
        <button
          type="button"
          className={`fb-toggle-button${direction === 'departure' ? ' is-active' : ''}`}
          data-testid="direction-departure"
          aria-pressed={direction === 'departure'}
          onClick={() => onDirectionChange('departure')}
        >
          <span className="fb-toggle-en">DEPARTURES</span>
          <span className="fb-toggle-ja">出発</span>
        </button>
        <button
          type="button"
          className={`fb-toggle-button${direction === 'arrival' ? ' is-active' : ''}`}
          data-testid="direction-arrival"
          aria-pressed={direction === 'arrival'}
          onClick={() => onDirectionChange('arrival')}
        >
          <span className="fb-toggle-en">ARRIVALS</span>
          <span className="fb-toggle-ja">到着</span>
        </button>
      </div>

      <div className="fb-route-filter" role="group" aria-label="国内・国際の絞り込み">
        {ROUTE_OPTIONS.map((option) => {
          const active = routeFilter === option.value
          return (
            <button
              key={option.value}
              type="button"
              className={`fb-filter-button${active ? ' is-active' : ''}`}
              data-testid={`filter-${option.value}`}
              aria-pressed={active}
              onClick={() => onRouteFilterChange(option.value)}
            >
              <span className="fb-filter-en">{option.en}</span>
              <span className="fb-filter-ja">{option.ja}</span>
            </button>
          )
        })}
      </div>

      <div className="fb-search">
        <label className="fb-search-label" htmlFor="fb-search-input">
          検索
        </label>
        <input
          id="fb-search-input"
          className="fb-search-input"
          data-testid="search-input"
          type="search"
          value={searchText}
          placeholder="便名・航空会社・行先・ステータス"
          autoComplete="off"
          onChange={(event) => onSearchTextChange(event.target.value)}
        />
        {searchText ? (
          <button
            type="button"
            className="fb-search-clear"
            data-testid="search-clear"
            aria-label="検索をクリア"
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
