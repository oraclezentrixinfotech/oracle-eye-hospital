const PAGE_SIZES = new Set([10, 25, 50, 100]);

export function getAdminQueryParam(searchParams, key) {
  const value =
    typeof searchParams?.get === "function"
      ? searchParams.get(key)
      : searchParams?.[key];
  return Array.isArray(value) ? value[0] : value;
}

export function parseAdminListQuery(searchParams, {
  sortFields,
  defaultSort,
  defaultDirection = "desc",
} = {}) {
  const requestedPage = Number.parseInt(getAdminQueryParam(searchParams, "page"), 10);
  const requestedPageSize = Number.parseInt(getAdminQueryParam(searchParams, "size"), 10);
  const requestedSort = getAdminQueryParam(searchParams, "sort");
  const requestedDirection = getAdminQueryParam(searchParams, "dir");

  return {
    page: Number.isFinite(requestedPage) && requestedPage > 0 ? requestedPage : 1,
    pageSize: PAGE_SIZES.has(requestedPageSize) ? requestedPageSize : 10,
    search: String(getAdminQueryParam(searchParams, "q") || "").trim().slice(0, 100),
    sortKey: sortFields?.includes(requestedSort) ? requestedSort : defaultSort,
    direction: requestedDirection === "asc" || requestedDirection === "desc"
      ? requestedDirection
      : defaultDirection,
  };
}

export function withAdminSearch(where, search, fields) {
  if (!search || fields.length === 0) return where;

  const searchCondition = {
    OR: fields.map((field) => ({
      [field]: { contains: search, mode: "insensitive" },
    })),
  };

  return where ? { AND: [where, searchCondition] } : searchCondition;
}

export function getAdminPaginationState(query, total, extra = {}) {
  const totalPages = Math.max(1, Math.ceil(total / query.pageSize));
  return {
    page: Math.min(query.page, totalPages),
    pageSize: query.pageSize,
    total,
    search: query.search,
    sortKey: query.sortKey,
    sortAsc: query.direction === "asc",
    ...extra,
  };
}

export async function getAdminPage(model, query, where, select, orderBy) {
  const [total, initialRows] = await Promise.all([
    model.count({ where }),
    model.findMany({
      where,
      orderBy,
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
      ...(select ? { select } : {}),
    }),
  ]);

  const pagination = getAdminPaginationState(query, total);
  const rows = pagination.page === query.page
    ? initialRows
    : await model.findMany({
        where,
        orderBy,
        skip: (pagination.page - 1) * query.pageSize,
        take: query.pageSize,
        ...(select ? { select } : {}),
      });

  return { rows, total, pagination };
}
