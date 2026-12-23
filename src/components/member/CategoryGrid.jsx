import { Link } from "@tanstack/react-router";
import DataBlock from "@/components/shell/DataBlock";

/** Two columns on a phone, four from 1024px. */
export default function CategoryGrid({ categories, counts }) {
  if (!categories.length) {
    return (
      <DataBlock
        title="No categories are live yet."
        note="Categories open as the catalogue grows."
      />
    );
  }

  return (
    <div className="lw-tiles lw-categories">
      {categories.map((category) => {
        const total = counts[category.code] ?? 0;
        return (
          <Link
            key={category.code}
            to="/category"
            search={{ code: category.code }}
            className="lw-tile"
          >
            <span className="tabular text-label text-app-meta">{category.code}</span>
            <span className="lw-category">
              {category.name}
            </span>
            <span className="mt-1 block text-label text-app-meta">
              {total} verified {total === 1 ? "supplier" : "suppliers"}
            </span>
          </Link>
        );
      })}
    </div>
  );
}