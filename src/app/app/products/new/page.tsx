import type { Metadata } from "next";
import { NewProductForm } from "@/components/dashboard/new-product-form";

export const metadata: Metadata = {
  title: "New product",
};

export default function NewProductPage() {
  return <NewProductForm />;
}
