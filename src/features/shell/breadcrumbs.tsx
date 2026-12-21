"use client";

import { Fragment } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { breadcrumbsFor } from "./nav";

export function Breadcrumbs() {
  const crumbs = breadcrumbsFor(usePathname());
  return (
    <Breadcrumb className="min-w-0">
      <BreadcrumbList className="flex-nowrap">
        {crumbs.map((crumb, i) => {
          const last = i === crumbs.length - 1;
          // Phones show only the current page; tablets leave out the root to fit long names.
          const parent = i === 0 ? "hidden lg:inline-flex" : "hidden md:inline-flex";
          return (
            <Fragment key={`${crumb.label}-${i}`}>
              <BreadcrumbItem className={last ? "min-w-0" : parent}>
                {crumb.href && !last ? (
                  <BreadcrumbLink asChild>
                    <Link href={crumb.href}>{crumb.label}</Link>
                  </BreadcrumbLink>
                ) : (
                  <BreadcrumbPage className="truncate font-medium">{crumb.label}</BreadcrumbPage>
                )}
              </BreadcrumbItem>
              {!last ? <BreadcrumbSeparator className={parent} /> : null}
            </Fragment>
          );
        })}
      </BreadcrumbList>
    </Breadcrumb>
  );
}
