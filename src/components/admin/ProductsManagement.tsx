import { useState, useEffect, useRef, useMemo } from "react";
import { supabase, DbProduct, AdminAdjustStockResult, StockMovement } from "@/lib/supabase";
import { uploadFileToSupabase, checkStorageBucketHealth } from "@/lib/upload";
import { logAdminActivity } from "@/lib/activityLogger";
import { getPrimaryProductImage } from "@/components/DbProductCard";
import { parseRpcError } from "@/lib/cart";
import {
  ADJUST_STOCK_REASONS,
  isLowStock,
  stockMovementReasonLabel,
  validateStockAdjustment,
  type AdjustStockReason,
} from "@/lib/inventory";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Plus,
  Trash2,
  X,
  Upload,
  Loader2,
  Package,
  Image as ImageIcon,
  Pencil,
  Search,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Check,
  Star,
  ExternalLink,
  ClipboardList,
  PackagePlus,
  History,
} from "lucide-react";

const STOCK_STATUSES = [
  "In Stock",
  "1 left",
  "2 left",
  "3 left",
  "Limited Stock",
  "Arriving Soon",
  "Available on Order",
  "Out of Stock",
] as const;
const PRODUCT_TYPES = ["bike", "component", "apparel", "accessory"] as const;
const TAGS = ["", "New Arrival", "Sale", "Pre-Owned", "Triathlon", "Track", "Frameset", "E-Bike"];

const CATEGORIES_BY_TYPE: Record<string, { key: string; label: string }[]> = {
  bike: [
    { key: "race-road",      label: "Race Road" },
    { key: "endurance-road", label: "Endurance Road" },
    { key: "gravel",         label: "Gravel" },
    { key: "mtb",            label: "MTB" },
    { key: "city-fitness",   label: "City / Fitness" },
    { key: "hybrid",         label: "Hybrid" },
    { key: "triathlon",      label: "Triathlon / TT" },
    { key: "track",          label: "Track Bikes" },
    { key: "ebikes",         label: "E-Bikes" },
    { key: "framesets",      label: "Frame Sets" },
    { key: "kids",           label: "Kids" },
    { key: "pre-owned",      label: "Pre-Owned" },
    { key: "restoration",    label: "Restoration" },
  ],
  component: [
    { key: "groupsets",       label: "Group sets" },
    { key: "drivetrain",      label: "Drivetrain" },
    { key: "brakes",          label: "Brakes" },
    { key: "wheels",          label: "Wheels" },
    { key: "tyres-tubes",     label: "Tyres & Tubes" },
    { key: "pedals",          label: "Pedals" },
    { key: "saddles",         label: "Saddles" },
    { key: "handlebars",      label: "Handlebars" },
    { key: "stems",           label: "Stems" },
    { key: "seat-posts",      label: "Seat posts" },
    { key: "chains",          label: "Chains" },
    { key: "cockpit",         label: "Cockpit" },
    { key: "cassettes",       label: "Cassettes" },
    { key: "bottom-brackets", label: "Bottom Brackets" },
    { key: "small-parts",     label: "Small parts" },
    { key: "shimano",         label: "Shimano" },
    { key: "sram",            label: "SRAM" },
  ],
  apparel: [
    { key: "jerseys",          label: "Jerseys" },
    { key: "shorts",           label: "Shorts" },
    { key: "bib-shorts",       label: "Bib Shorts" },
    { key: "gloves",           label: "Gloves" },
    { key: "socks",            label: "Socks" },
    { key: "eyewear",          label: "Eyewear" },
    { key: "jackets-rainwear", label: "Jackets / Rainwear" },
    { key: "triathlon",        label: "Triathlon" },
    { key: "arm-covers",       label: "Arm Covers" },
    { key: "leg-covers",       label: "Leg Covers" },
    { key: "shoes",            label: "Shoes" },
    { key: "shoe-covers",      label: "Shoe Covers" },
    { key: "insoles",          label: "Insoles" },
    { key: "headwear",         label: "Headwear" },
  ],
  accessory: [
    { key: "helmets",         label: "Helmets" },
    { key: "lights",          label: "Lights" },
    { key: "pumps",           label: "Pumps" },
    { key: "locks",           label: "Locks" },
    { key: "tools",           label: "Tools" },
    { key: "bike-care",       label: "Bike Care" },
    { key: "bike-storage",    label: "Bike Storage" },
    { key: "bags",            label: "Bags" },
    { key: "hydration",       label: "Hydration" },
    { key: "car-racks",       label: "Car Racks" },
    { key: "training-tech",   label: "Training Tech" },
    { key: "indoor-training", label: "Indoor Training" },
    { key: "bar-tape",        label: "Bar Tape" },
    { key: "fenders",         label: "Fenders" },
    { key: "grips",           label: "Grips" },
    { key: "mounts",          label: "Mounts" },
  ],
};

/** MRP is kept in the specifications (shown as information), separate from Price / Original Price. */
const MRP_SPEC_KEY = "MRP (₹)";

// P9-05: this used to be a hand-written, syntactically invalid copy of the storage setup (a `DROP POLICY`
// with a trailing `FOR UPDATE USING (...)` clause, which is not valid SQL) that also never dropped the old
// public-write policies. It is now the exact, verified text of the product-images section of
// `supabase/sql/phase-02/004_storage.sql` -- the file this admin should actually run -- so the two can never
// drift out of sync and the pasted script can never fail with a syntax error.
export const STORAGE_SETUP_SQL = `-- From supabase/sql/phase-02/004_storage.sql (product-images section).
-- Run the full file instead if you haven't applied Phase 2 storage yet; this is safe to re-run on its own.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'product-images',
  'product-images',
  true,
  10485760,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
ON CONFLICT (id) DO UPDATE SET
  public = true,
  file_size_limit = 10485760,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

-- Drop every legacy policy on storage.objects, both naming schemes:
-- From supabase_schema.sql:
DROP POLICY IF EXISTS "Allow public read product-images" ON storage.objects;
DROP POLICY IF EXISTS "Allow public insert product-images" ON storage.objects;
DROP POLICY IF EXISTS "Allow public update product-images" ON storage.objects;
DROP POLICY IF EXISTS "Allow public delete product-images" ON storage.objects;
-- From scripts/setup-storage.sql (same 4 names, plus these 2):
DROP POLICY IF EXISTS "Public Access" ON storage.objects;
DROP POLICY IF EXISTS "Allow all storage access" ON storage.objects;

-- New least-privilege policies: public read, admin-only write.
DROP POLICY IF EXISTS "product_images_select" ON storage.objects;
CREATE POLICY "product_images_select" ON storage.objects
  FOR SELECT
  USING (bucket_id = 'product-images');

DROP POLICY IF EXISTS "product_images_insert" ON storage.objects;
CREATE POLICY "product_images_insert" ON storage.objects
  FOR INSERT
  WITH CHECK (bucket_id = 'product-images' AND is_admin());

DROP POLICY IF EXISTS "product_images_update" ON storage.objects;
CREATE POLICY "product_images_update" ON storage.objects
  FOR UPDATE
  USING (bucket_id = 'product-images' AND is_admin());

DROP POLICY IF EXISTS "product_images_delete" ON storage.objects;
CREATE POLICY "product_images_delete" ON storage.objects
  FOR DELETE
  USING (bucket_id = 'product-images' AND is_admin());`;

const emptyForm = (): Omit<DbProduct, "id" | "created_at"> => ({
  name: "",
  brand: "",
  category: "",
  type: "bike",
  price: 0,
  original_price: undefined,
  description: "",
  images: [],
  specifications: {},
  stock_quantity: 0,
  stock_status: "In Stock",
  tag: "",
  size: "",
  color: "",
  is_active: true,
  variant_stock: {},
});

const TYPE_FILTERS = [
  { key: "all",       label: "All" },
  { key: "bike",      label: "Bikes" },
  { key: "component", label: "Components" },
  { key: "apparel",   label: "Apparels" },
  { key: "accessory", label: "Accessories" },
] as const;

type TypeFilter = typeof TYPE_FILTERS[number]["key"];

const ProductsManagement = () => {
  const [products, setProducts] = useState<DbProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm());
  const [submitting, setSubmitting] = useState(false);
  const [specKey, setSpecKey] = useState("");
  const [specValue, setSpecValue] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadProgressText, setUploadProgressText] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [customSize, setCustomSize] = useState("");
  const [customColor, setCustomColor] = useState("");
  const [storageStatus, setStorageStatus] = useState<{
    checked: boolean;
    available: boolean;
    message: string;
  }>({ checked: false, available: true, message: "" });
  const [showStorageGuide, setShowStorageGuide] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [lowStockOnly, setLowStockOnly] = useState(false);

  // ---- Phase 4: Adjust stock dialog ----
  const [adjustingProduct, setAdjustingProduct] = useState<DbProduct | null>(null);
  const [adjustVariantKey, setAdjustVariantKey] = useState("");
  const [adjustDelta, setAdjustDelta] = useState<string>("");
  const [adjustReason, setAdjustReason] = useState<AdjustStockReason>("receipt");
  const [adjustNote, setAdjustNote] = useState("");
  const [adjustSubmitting, setAdjustSubmitting] = useState(false);

  // ---- Phase 4: Stock history dialog ----
  const [historyProduct, setHistoryProduct] = useState<DbProduct | null>(null);
  const [historyRows, setHistoryRows] = useState<StockMovement[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const addSize = (val: string) => {
    const trimmed = val.trim();
    if (!trimmed) return;
    const sizes = (form.size || "").split(" / ").filter(Boolean);
    if (!sizes.includes(trimmed)) {
      sizes.push(trimmed);
      setForm((f) => ({ ...f, size: sizes.join(" / ") }));
    }
    setCustomSize("");
  };

  const removeSize = (idx: number) => {
    const sizes = (form.size || "").split(" / ").filter(Boolean);
    sizes.splice(idx, 1);
    setForm((f) => ({ ...f, size: sizes.join(" / ") }));
  };

  const addColor = (val: string) => {
    const trimmed = val.trim();
    if (!trimmed) return;
    const colors = (form.color || "").split(" / ").filter(Boolean);
    if (!colors.includes(trimmed)) {
      colors.push(trimmed);
      setForm((f) => ({ ...f, color: colors.join(" / ") }));
    }
    setCustomColor("");
  };

  const removeColor = (idx: number) => {
    const colors = (form.color || "").split(" / ").filter(Boolean);
    colors.splice(idx, 1);
    setForm((f) => ({ ...f, color: colors.join(" / ") }));
  };

  const variants = useMemo(() => {
    const sList = (form.size || "").split(" / ").filter(Boolean);
    const cList = (form.color || "").split(" / ").filter(Boolean);
    
    if (sList.length === 0 && cList.length === 0) {
      return [];
    }
    if (sList.length > 0 && cList.length === 0) {
      return sList.map(s => ({ size: s, color: "", key: s }));
    }
    if (sList.length === 0 && cList.length > 0) {
      return cList.map(c => ({ size: "", color: c, key: c }));
    }
    
    const combos: { size: string; color: string; key: string }[] = [];
    sList.forEach(s => {
      cList.forEach(c => {
        combos.push({ size: s, color: c, key: `${s} / ${c}` });
      });
    });
    return combos;
  }, [form.size, form.color]);

  const handleQuantityChange = (qty: number) => {
    // Phase 4: stock_quantity is read-only once a product is being edited (use "Adjust stock" instead) -
    // this handler is only ever wired to the quantity input while creating a new product.
    if (editingId) return;
    setForm((f) => {
      let nextStatus = f.stock_status;
      if (qty === 0) {
        if (f.stock_status !== "Arriving Soon" && f.stock_status !== "Available on Order") {
          nextStatus = "Out of Stock";
        }
      } else if (qty === 1) {
        nextStatus = "1 left";
      } else if (qty === 2) {
        nextStatus = "2 left";
      } else if (qty === 3) {
        nextStatus = "3 left";
      } else if (qty > 3) {
        if (
          f.stock_status === "1 left" ||
          f.stock_status === "2 left" ||
          f.stock_status === "3 left" ||
          f.stock_status === "Out of Stock"
        ) {
          nextStatus = "In Stock";
        }
      }
      return { ...f, stock_quantity: qty, stock_status: nextStatus };
    });
  };

  const handleStockStatusChange = (status: string) => {
    setForm((f) => {
      // Phase 4: while editing, stock_quantity is read-only (managed by "Adjust stock" + the ledger), so
      // changing the status here only ever changes the label (e.g. to "Arriving Soon"), never the quantity.
      if (editingId) return { ...f, stock_status: status };
      let nextQty = f.stock_quantity;
      if (status === "1 left" && nextQty !== 1) nextQty = 1;
      if (status === "2 left" && nextQty !== 2) nextQty = 2;
      if (status === "3 left" && nextQty !== 3) nextQty = 3;
      if (status === "Out of Stock" && nextQty > 0) nextQty = 0;
      if (status === "In Stock" && nextQty === 0) nextQty = 5;
      return { ...f, stock_status: status, stock_quantity: nextQty };
    });
  };

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const matchesType = typeFilter === "all" || p.type === typeFilter;
      if (!matchesType) return false;
      if (lowStockOnly && !isLowStock(p)) return false;
      if (!q) return true;
      const categoryLabel =
        CATEGORIES_BY_TYPE[p.type]?.find((c) => c.key === p.category)?.label ??
        p.category;
      return (
        p.name.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q) ||
        categoryLabel.toLowerCase().includes(q) ||
        p.type.toLowerCase().includes(q)
      );
    });
  }, [products, search, typeFilter, lowStockOnly]);

  const lowStockCount = useMemo(() => products.filter(isLowStock).length, [products]);

  useEffect(() => {
    fetchProducts();
    checkStorageBucketHealth().then((res) => {
      setStorageStatus({ checked: true, available: res.available, message: res.message });
    });
  }, []);

  const fetchProducts = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("db_products")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) toast.error("Failed to load products");
    else setProducts(data || []);
    setLoading(false);
  };

  const handleImageFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setUploadingImage(true);
    let successStorageCount = 0;
    let fallbackCount = 0;
    const newImages: string[] = [];

    try {
      for (let i = 0; i < files.length; i++) {
        setUploadProgressText(`Uploading ${i + 1} of ${files.length}...`);
        const file = files[i];
        const res = await uploadFileToSupabase(file, "products");
        if (res.url) {
          newImages.push(res.url);
          if (res.isFallback) fallbackCount++;
          else successStorageCount++;
        }
      }

      setForm((f) => ({ ...f, images: [...f.images, ...newImages] }));

      if (successStorageCount > 0) {
        toast.success(`${successStorageCount} image(s) uploaded to Supabase Storage`);
      } else if (fallbackCount > 0) {
        toast.info(
          `${fallbackCount} image(s) optimized & ready (using compressed fallback)`
        );
      }
    } catch (err: unknown) {
      console.error(err);
      toast.error("Image upload failed.");
    } finally {
      setUploadingImage(false);
      setUploadProgressText("");
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const addImageUrl = () => {
    if (!imageUrl.trim()) return;
    setForm((f) => ({ ...f, images: [...f.images, imageUrl.trim()] }));
    setImageUrl("");
  };

  const removeImage = (idx: number) => {
    setForm((f) => ({ ...f, images: f.images.filter((_, i) => i !== idx) }));
  };

  const setPrimaryImage = (idx: number) => {
    if (idx === 0) return;
    setForm((f) => {
      const copy = [...f.images];
      const [chosen] = copy.splice(idx, 1);
      return { ...f, images: [chosen, ...copy] };
    });
    toast.success("Primary image updated");
  };

  const copySetupSql = () => {
    navigator.clipboard.writeText(STORAGE_SETUP_SQL);
    setCopiedSql(true);
    toast.success("SQL copied to clipboard!");
    setTimeout(() => setCopiedSql(false), 2500);
  };

  const addSpec = () => {
    if (!specKey.trim() || !specValue.trim()) return;
    setForm((f) => ({ ...f, specifications: { ...f.specifications, [specKey.trim()]: specValue.trim() } }));
    setSpecKey("");
    setSpecValue("");
  };

  const removeSpec = (key: string) => {
    setForm((f) => {
      const specs = { ...f.specifications };
      delete specs[key];
      return { ...f, specifications: specs };
    });
  };

  const openEdit = (p: DbProduct) => {
    setEditingId(p.id!);
    // Normalize images into an array
    let normalizedImages: string[] = [];
    if (Array.isArray(p.images)) {
      normalizedImages = p.images.filter(Boolean);
    } else if (typeof p.images === "string" && (p.images as string).trim()) {
      try {
        const parsed = JSON.parse(p.images);
        normalizedImages = Array.isArray(parsed) ? parsed.filter(Boolean) : [p.images];
      } catch {
        normalizedImages = [p.images];
      }
    }

    setForm({
      name: p.name,
      brand: p.brand,
      category: p.category,
      type: p.type,
      price: p.price,
      original_price: p.original_price,
      description: p.description || "",
      images: normalizedImages,
      specifications: p.specifications || {},
      stock_quantity: p.stock_quantity || 0,
      stock_status: p.stock_status || "In Stock",
      tag: p.tag || "",
      size: p.size || "",
      color: p.color || "",
      is_active: p.is_active ?? true,
      variant_stock: p.variant_stock || {},
    });
    setShowForm(true);
  };

  const closeForm = () => {
    setShowForm(false);
    setEditingId(null);
    setForm(emptyForm());
    setSpecKey("");
    setSpecValue("");
    setImageUrl("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name || !form.brand || !form.category || form.price <= 0) {
      toast.error("Please fill all required fields (Name, Brand, Category, Price).");
      return;
    }
    setSubmitting(true);
    try {
      const sanitizedImages = (form.images || [])
        .map((img) => (typeof img === "string" ? img.trim() : ""))
        .filter((img) => img.length > 0);

      // Phase 4: stock_quantity and variant_stock are never part of the update payload - the
      // db_products_guard_stock trigger rejects any direct UPDATE that changes either of them, and those
      // fields are managed exclusively through "Adjust stock" (admin_adjust_stock) once a product exists.
      // They are still sent on create: the guard only applies to UPDATE, never to INSERT.
      const basePayload = {
        name: form.name.trim(),
        brand: form.brand.trim(),
        category: form.category.trim(),
        type: form.type,
        price: Number(form.price),
        original_price: form.original_price ? Number(form.original_price) : null,
        description: form.description?.trim() || null,
        images: sanitizedImages,
        specifications: form.specifications || {},
        stock_status: form.stock_status || "In Stock",
        tag: form.tag || null,
        size: form.size || null,
        color: form.color || null,
        is_active: form.is_active ?? true,
        on_sale: Boolean(form.on_sale || (form.original_price && Number(form.original_price) > Number(form.price))),
      };

      if (editingId) {
        const { error } = await supabase.from("db_products").update(basePayload).eq("id", editingId);
        if (error) throw error;
        toast.success("Product updated successfully");
        await logAdminActivity("UPDATE_PRODUCT", `Updated product "${basePayload.brand} ${basePayload.name}" (Price: ₹${basePayload.price})`);
        setProducts((prev) => prev.map((p) => p.id === editingId ? { ...p, ...basePayload } : p));
        closeForm();
      } else {
        const payload = {
          ...basePayload,
          stock_quantity: Number(form.stock_quantity) || 0,
          variant_stock: form.variant_stock || {},
        };
        const { data, error } = await supabase.from("db_products").insert([payload]).select();
        if (error) throw error;
        toast.success("Product created successfully");
        await logAdminActivity("CREATE_PRODUCT", `Created product "${payload.brand} ${payload.name}" (Price: ₹${payload.price}, Category: ${payload.category})`);
        closeForm();
        if (data && data[0]) {
          setProducts((prev) => [data[0], ...prev]);
        } else {
          fetchProducts();
        }
      }
    } catch (err: unknown) {
      console.error("Failed to save product:", err);
      toast.error(err instanceof Error ? err.message : "Failed to save product");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Delete this product?")) return;
    const deletedProduct = products.find((p) => p.id === id);
    const { error } = await supabase.from("db_products").delete().eq("id", id);
    if (error) toast.error("Failed to delete product");
    else {
      toast.success("Product deleted");
      const nameLabel = deletedProduct ? `"${deletedProduct.brand} ${deletedProduct.name}"` : `ID ${id}`;
      await logAdminActivity("DELETE_PRODUCT", `Deleted product ${nameLabel}`);
      setProducts((p) => p.filter((pr) => pr.id !== id));
    }
  };

  // ---- Phase 4: Adjust stock ----
  const openAdjust = (p: DbProduct) => {
    setAdjustingProduct(p);
    setAdjustVariantKey(Object.keys(p.variant_stock || {})[0] || "");
    setAdjustDelta("");
    setAdjustReason("receipt");
    setAdjustNote("");
  };

  const closeAdjust = () => {
    setAdjustingProduct(null);
    setAdjustVariantKey("");
    setAdjustDelta("");
    setAdjustNote("");
  };

  const handleAdjustStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustingProduct) return;
    const variantKeys = Object.keys(adjustingProduct.variant_stock || {});
    const hasVariants = variantKeys.length > 0;
    const delta = parseInt(adjustDelta, 10);
    const currentQuantity = hasVariants
      ? Number(adjustingProduct.variant_stock?.[adjustVariantKey] ?? 0)
      : adjustingProduct.stock_quantity;

    const validation = validateStockAdjustment({
      delta,
      reason: adjustReason,
      hasVariants,
      variantKey: adjustVariantKey || null,
      currentQuantity,
    });
    if (!validation.valid) {
      toast.error(parseRpcError(validation.error));
      return;
    }

    setAdjustSubmitting(true);
    try {
      const { data, error } = await supabase.rpc("admin_adjust_stock", {
        p_product_id: adjustingProduct.id,
        p_variant_key: hasVariants ? adjustVariantKey : null,
        p_delta: delta,
        p_reason: adjustReason,
        p_note: adjustNote.trim() || null,
      });
      if (error) throw error;
      const result = data as AdminAdjustStockResult;
      toast.success("Stock adjusted");
      await logAdminActivity(
        "ADJUST_STOCK",
        `Adjusted stock for "${adjustingProduct.brand} ${adjustingProduct.name}"${adjustVariantKey ? ` (${adjustVariantKey})` : ""} by ${delta > 0 ? "+" : ""}${delta} (${adjustReason})`
      );
      setProducts((prev) =>
        prev.map((p) =>
          p.id === adjustingProduct.id
            ? { ...p, stock_quantity: result.stock_quantity, variant_stock: result.variant_stock, stock_status: result.stock_status }
            : p
        )
      );
      closeAdjust();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : undefined;
      toast.error(parseRpcError(message));
    } finally {
      setAdjustSubmitting(false);
    }
  };

  // ---- Phase 4: Stock history ----
  const openHistory = async (p: DbProduct) => {
    setHistoryProduct(p);
    setHistoryLoading(true);
    const { data, error } = await supabase
      .from("stock_movements")
      .select("*")
      .eq("product_id", p.id)
      .order("created_at", { ascending: false });
    if (error) toast.error("Failed to load stock history");
    setHistoryRows((data as StockMovement[]) || []);
    setHistoryLoading(false);
  };

  const closeHistory = () => {
    setHistoryProduct(null);
    setHistoryRows([]);
  };

  return (
    <div className="space-y-6">
      {/* Storage Health Alert Banner (if bucket not ready) */}
      {storageStatus.checked && !storageStatus.available && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <h4 className="text-sm font-bold text-amber-900">
                Supabase Storage Bucket Setup Recommended
              </h4>
              <p className="text-xs text-amber-700 mt-0.5">
                The <code className="bg-amber-100 px-1 py-0.5 rounded font-mono">product-images</code> storage bucket is not created in Supabase yet.
                Uploaded images will be compressed and stored safely as fallback, but native Supabase Storage is recommended for large catalogs.
              </p>
            </div>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setShowStorageGuide(true)}
            className="shrink-0 border-amber-300 bg-white text-amber-900 hover:bg-amber-100 text-xs font-semibold"
          >
            Setup SQL Guide
          </Button>
        </div>
      )}

      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h2 className="text-2xl font-bold text-gray-900">Products</h2>
            {storageStatus.checked && (
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                  storageStatus.available
                    ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                    : "bg-amber-50 text-amber-700 border border-amber-200"
                }`}
                title={storageStatus.message}
              >
                {storageStatus.available ? (
                  <>
                    <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                    Storage Active
                  </>
                ) : (
                  <>
                    <AlertTriangle className="w-3 h-3 text-amber-600" />
                    Storage Fallback Mode
                  </>
                )}
              </span>
            )}
          </div>
          <p className="text-sm text-gray-500 mt-0.5">
            {filteredProducts.length === products.length
              ? `${products.length} products in database`
              : `${filteredProducts.length} of ${products.length} products`}
          </p>
        </div>
        <Button onClick={() => setShowForm(true)} className="gap-2">
          <Plus className="w-4 h-4" /> Add Product
        </Button>
      </div>

      {/* Search + Type Filter */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, brand or category…"
            className="w-full pl-9 pr-9 py-2.5 border border-gray-300 rounded-lg text-sm focus:outline-none focus:border-gray-500 bg-white"
          />
          {search && (
            <button
              onClick={() => setSearch("")}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
        <div className="flex gap-1.5 shrink-0">
          {TYPE_FILTERS.map(({ key, label }) => (
            <button
              key={key}
              onClick={() => setTypeFilter(key)}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors border ${
                typeFilter === key
                  ? "bg-gray-900 text-white border-gray-900"
                  : "bg-white text-gray-600 border-gray-300 hover:border-gray-400"
              }`}
            >
              {label}
              {key !== "all" && (
                <span className="ml-1.5 opacity-60">
                  {products.filter((p) => p.type === key).length}
                </span>
              )}
            </button>
          ))}
          <button
            onClick={() => setLowStockOnly((v) => !v)}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors border flex items-center gap-1.5 ${
              lowStockOnly
                ? "bg-amber-600 text-white border-amber-600"
                : "bg-white text-amber-700 border-amber-300 hover:border-amber-400"
            }`}
            title="Stock quantity at or below 5, excluding products available on order"
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>Low Stock</span>
            <span className="opacity-70">{lowStockCount}</span>
          </button>
        </div>
      </div>

      {/* Storage Guide Modal */}
      {showStorageGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between p-5 border-b border-gray-200">
              <h3 className="font-bold text-gray-900 text-base flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-amber-600" />
                Setup Supabase Storage Bucket ('product-images')
              </h3>
              <button onClick={() => setShowStorageGuide(false)} className="text-gray-400 hover:text-gray-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-4 text-sm text-gray-600">
              <p>
                To enable direct high-speed image uploads to Supabase Storage, run the SQL script below (the exact
                product-images section of <code className="text-xs">supabase/sql/phase-02/004_storage.sql</code> in
                the repo) in your Supabase SQL editor:
              </p>
              <ol className="list-decimal pl-5 space-y-1.5 text-xs text-gray-700 font-medium">
                <li>
                  Open{" "}
                  <a
                    href="https://supabase.com/dashboard/project/yeejxvxyabrmnpdnziek/sql/new"
                    target="_blank"
                    rel="noreferrer"
                    className="text-blue-600 underline inline-flex items-center gap-1"
                  >
                    Supabase SQL Editor <ExternalLink className="w-3 h-3" />
                  </a>
                </li>
                <li>Copy and paste the SQL below into the editor</li>
                <li>Click <strong>Run</strong></li>
              </ol>

              <div className="relative">
                <pre className="bg-gray-900 text-gray-100 p-3 rounded-lg text-xs font-mono overflow-x-auto max-h-56">
                  {STORAGE_SETUP_SQL}
                </pre>
                <button
                  type="button"
                  onClick={copySetupSql}
                  className="absolute top-2 right-2 px-2.5 py-1 bg-white/10 hover:bg-white/20 text-white rounded text-xs flex items-center gap-1.5 transition-colors"
                >
                  {copiedSql ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedSql ? "Copied!" : "Copy SQL"}
                </button>
              </div>
            </div>
            <div className="p-4 bg-gray-50 border-t border-gray-200 flex justify-end gap-2">
              <Button onClick={() => setShowStorageGuide(false)}>Close</Button>
            </div>
          </div>
        </div>
      )}

      {/* Create Product Modal */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 overflow-y-auto py-8">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl mx-4 my-auto">
            <div className="flex items-center justify-between p-6 border-b border-gray-200">
              <h3 className="text-lg font-bold text-gray-900">{editingId ? "Edit Product" : "Create New Product"}</h3>
              <button onClick={closeForm} className="text-gray-400 hover:text-gray-600 transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="p-6 space-y-5">
              {/* Basic Info */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1.5">Product Name *</label>
                  <input
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-gray-500"
                    placeholder="e.g. Trek Domane SL5"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1.5">Brand *</label>
                  <input
                    type="text"
                    required
                    value={form.brand}
                    onChange={(e) => setForm((f) => ({ ...f, brand: e.target.value }))}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-gray-500"
                    placeholder="e.g. Trek"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1.5">Type *</label>
                  <select
                    value={form.type}
                    onChange={(e) => setForm((f) => ({ ...f, type: e.target.value as DbProduct["type"], category: "" }))}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-gray-500 bg-white"
                  >
                    {PRODUCT_TYPES.map((t) => (
                      <option key={t} value={t}>{t.charAt(0).toUpperCase() + t.slice(1)}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1.5">Category *</label>
                  <select
                    value={form.category}
                    onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-gray-500 bg-white"
                  >
                    <option value="">Select category</option>
                    {(CATEGORIES_BY_TYPE[form.type] || []).map(({ key, label }) => (
                      <option key={key} value={key}>{label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1.5">Price (₹) *</label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={form.price || ""}
                    onChange={(e) => setForm((f) => ({ ...f, price: parseFloat(e.target.value) || 0 }))}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-gray-500"
                    placeholder="0"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1.5">Original Price (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={form.original_price || ""}
                    onChange={(e) => setForm((f) => ({ ...f, original_price: parseFloat(e.target.value) || undefined }))}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-gray-500"
                    placeholder="For showing discount"
                  />
                  <p className="text-[10px] text-gray-500 mt-1">Higher than Price → product is shown as on sale.</p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1.5">MRP (₹, reference only)</label>
                  <input
                    type="number"
                    min={0}
                    value={form.specifications?.[MRP_SPEC_KEY] ?? ""}
                    onChange={(e) =>
                      setForm((f) => {
                        const specs = { ...(f.specifications || {}) };
                        if (e.target.value) specs[MRP_SPEC_KEY] = e.target.value;
                        else delete specs[MRP_SPEC_KEY];
                        return { ...f, specifications: specs };
                      })
                    }
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-gray-500"
                    placeholder="Manufacturer / importer MRP"
                  />
                  <p className="text-[10px] text-gray-500 mt-1">Listed with the specifications; never creates a sale badge.</p>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1.5">Visibility</label>
                  <label className="flex items-center gap-2 border border-gray-300 rounded-lg px-3 py-2 text-sm cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={form.is_active ?? true}
                      onChange={(e) => setForm((f) => ({ ...f, is_active: e.target.checked }))}
                      aria-label="Published"
                    />
                    <span className="font-semibold">{form.is_active ?? true ? "Published" : "Unpublished"}</span>
                  </label>
                  <p className="text-[10px] text-gray-500 mt-1">Unpublished products are hidden from customers, including their direct link.</p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {/* Size Manager */}
                <div className="md:col-span-1">
                  <label className="block text-xs font-semibold text-gray-600 mb-1.5">Size (Select or Type)</label>
                  <div className="flex flex-wrap gap-1.5 mb-2 p-2 border border-gray-200 rounded-lg min-h-[42px] bg-gray-50 max-h-28 overflow-y-auto">
                    {(form.size || "").split(" / ").filter(Boolean).length > 0 ? (
                      (form.size || "").split(" / ").filter(Boolean).map((s, idx) => (
                        <span key={idx} className="inline-flex items-center gap-1 bg-white px-2 py-1 rounded text-xs font-semibold text-gray-800 border border-gray-200 shadow-sm">
                          {s}
                          <button
                            type="button"
                            onClick={() => removeSize(idx)}
                            className="text-gray-400 hover:text-red-500 transition-colors"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))
                    ) : (
                      <span className="text-xs text-gray-400 my-auto ml-1">No sizes added</span>
                    )}
                  </div>

                  {/* Preset Dropdown */}
                  <select
                    onChange={(e) => {
                      const val = e.target.value;
                      if (!val) return;
                      addSize(val);
                      e.target.value = "";
                    }}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs focus:outline-none focus:border-gray-500 bg-white mb-2"
                  >
                    <option value="">+ Select standard size...</option>
                    <optgroup label="Apparel & Standard Sizes">
                      <option value="XXXS">XXXS</option>
                      <option value="XXS">XXS</option>
                      <option value="XS">XS</option>
                      <option value="S">S</option>
                      <option value="M">M</option>
                      <option value="L">L</option>
                      <option value="XL">XL</option>
                      <option value="XXL">XXL</option>
                      <option value="XXXL">XXXL</option>
                      <option value="XXXXL">XXXXL</option>
                      <option value="One Size">One Size</option>
                    </optgroup>
                    <optgroup label="Dual Sizes">
                      <option value="XXS / XS">XXS / XS</option>
                      <option value="XS / S">XS / S</option>
                      <option value="S / M">S / M</option>
                      <option value="M / L">M / L</option>
                      <option value="L / XL">L / XL</option>
                      <option value="XL / XXL">XL / XXL</option>
                    </optgroup>
                    <optgroup label="Bike Frame Sizes (cm)">
                      <option value="44">44</option>
                      <option value="46">46</option>
                      <option value="48">48</option>
                      <option value="49">49</option>
                      <option value="50">50</option>
                      <option value="51">51</option>
                      <option value="52">52</option>
                      <option value="53">53</option>
                      <option value="54">54</option>
                      <option value="55">55</option>
                      <option value="56">56</option>
                      <option value="58">58</option>
                      <option value="60">60</option>
                      <option value="62">62</option>
                    </optgroup>
                    <optgroup label="Wheel / Youth Sizes">
                      <option value="12&quot;">12&quot;</option>
                      <option value="16&quot;">16&quot;</option>
                      <option value="20&quot;">20&quot;</option>
                      <option value="24&quot;">24&quot;</option>
                      <option value="26&quot;">26&quot;</option>
                      <option value="27.5&quot;">27.5&quot;</option>
                      <option value="29&quot;">29&quot;</option>
                      <option value="700c">700c</option>
                      <option value="650b">650b</option>
                    </optgroup>
                  </select>

                  {/* Custom Size Input */}
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={customSize}
                      onChange={(e) => setCustomSize(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addSize(customSize);
                        }
                      }}
                      placeholder="Custom size..."
                      className="w-full border border-gray-300 rounded-lg px-2.5 py-1 text-xs focus:outline-none focus:border-gray-500"
                    />
                    <button
                      type="button"
                      onClick={() => addSize(customSize)}
                      className="px-2.5 py-1 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg text-xs font-semibold shrink-0"
                    >
                      + Add
                    </button>
                  </div>
                </div>

                {/* Color Manager */}
                <div className="md:col-span-1">
                  <label className="block text-xs font-semibold text-gray-600 mb-1.5">Color (Select or Type)</label>
                  <div className="flex flex-wrap gap-1.5 mb-2 p-2 border border-gray-200 rounded-lg min-h-[42px] bg-gray-50 max-h-28 overflow-y-auto">
                    {(form.color || "").split(" / ").filter(Boolean).length > 0 ? (
                      (form.color || "").split(" / ").filter(Boolean).map((c, idx) => (
                        <span key={idx} className="inline-flex items-center gap-1 bg-white px-2 py-1 rounded text-xs font-semibold text-gray-800 border border-gray-200 shadow-sm">
                          {c}
                          <button
                            type="button"
                            onClick={() => removeColor(idx)}
                            className="text-gray-400 hover:text-red-500 transition-colors"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))
                    ) : (
                      <span className="text-xs text-gray-400 my-auto ml-1">No colors added</span>
                    )}
                  </div>

                  <select
                    onChange={(e) => {
                      const val = e.target.value;
                      if (!val) return;
                      addColor(val);
                      e.target.value = "";
                    }}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs focus:outline-none focus:border-gray-500 bg-white mb-2"
                  >
                    <option value="">+ Select standard color...</option>
                    <option value="Black">Black</option>
                    <option value="White">White</option>
                    <option value="Red">Red</option>
                    <option value="Blue">Blue</option>
                    <option value="Green">Green</option>
                    <option value="Yellow">Yellow</option>
                    <option value="Orange">Orange</option>
                    <option value="Grey">Grey</option>
                    <option value="Silver">Silver</option>
                    <option value="Gold">Gold</option>
                    <option value="Matte Black">Matte Black</option>
                    <option value="Gloss Black">Gloss Black</option>
                    <option value="Celeste">Celeste</option>
                  </select>

                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={customColor}
                      onChange={(e) => setCustomColor(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addColor(customColor);
                        }
                      }}
                      placeholder="Custom color..."
                      className="w-full border border-gray-300 rounded-lg px-2.5 py-1 text-xs focus:outline-none focus:border-gray-500"
                    />
                    <button
                      type="button"
                      onClick={() => addColor(customColor)}
                      className="px-2.5 py-1 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg text-xs font-semibold shrink-0"
                    >
                      + Add
                    </button>
                  </div>
                </div>

                {/* Tag */}
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1.5">Tag</label>
                  <select
                    value={form.tag || ""}
                    onChange={(e) => setForm((f) => ({ ...f, tag: e.target.value }))}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-gray-500 bg-white"
                  >
                    {TAGS.map((t) => <option key={t} value={t}>{t || "None"}</option>)}
                  </select>
                </div>
              </div>

              {/* Stock Quantity & Availability */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-gray-50/80 p-4 rounded-xl border border-gray-200">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-semibold text-gray-700">Stock Quantity *</label>
                    <span className="text-[10px] text-gray-500">
                      {editingId ? "Use “Adjust Stock” to change" : variants.length > 0 ? "Calculated from variants" : "Auto-updates availability"}
                    </span>
                  </div>
                  <input
                    type="number"
                    min={0}
                    disabled={variants.length > 0 || !!editingId}
                    value={form.stock_quantity}
                    onChange={(e) => handleQuantityChange(parseInt(e.target.value) || 0)}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm font-semibold focus:outline-none focus:border-gray-500 bg-white disabled:bg-gray-100 disabled:text-gray-500 disabled:cursor-not-allowed"
                    placeholder="0"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-semibold text-gray-700">Availability / Stock Status *</label>
                    {form.stock_quantity > 0 && form.stock_quantity <= 3 && (
                      <span className="text-[10px] font-bold text-amber-600 uppercase">
                        {form.stock_quantity} left based on qty
                      </span>
                    )}
                  </div>
                  <select
                    value={form.stock_status}
                    onChange={(e) => handleStockStatusChange(e.target.value)}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm font-semibold focus:outline-none focus:border-gray-500 bg-white"
                  >
                    <optgroup label="Available / In Stock">
                      <option value="In Stock">In stock</option>
                      <option value="1 left">1 left (Only 1 item left)</option>
                      <option value="2 left">2 left (Only 2 items left)</option>
                      <option value="3 left">3 left (Only 3 items left)</option>
                      <option value="Limited Stock">Limited Stock</option>
                    </optgroup>
                    <optgroup label="On Order / Future">
                      <option value="Arriving Soon">Arriving soon</option>
                      <option value="Available on Order">Available on order</option>
                    </optgroup>
                    <optgroup label="Unavailable">
                      <option value="Out of Stock">Out of stock</option>
                    </optgroup>
                  </select>
                </div>
              </div>

              {/* Variant Stocks Editor */}
              {variants.length > 0 && (
                <div className="bg-gray-50/50 p-4 rounded-xl border border-gray-200">
                  <div className="flex items-center justify-between mb-3">
                    <h4 className="text-xs font-bold text-gray-700 uppercase tracking-wider">Stock by Size & Color</h4>
                    {editingId && (
                      <span className="text-[10px] text-gray-500">Use &ldquo;Adjust Stock&rdquo; to change</span>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-60 overflow-y-auto pr-1">
                    {variants.map((v) => {
                      const qty = form.variant_stock?.[v.key] ?? 0;
                      return (
                        <div key={v.key} className="flex items-center justify-between bg-white p-2.5 rounded-lg border border-gray-200 shadow-sm">
                          <span className="text-xs font-bold text-gray-800">{v.key}</span>
                          <input
                            type="number"
                            min={0}
                            disabled={!!editingId}
                            value={qty}
                            onChange={(e) => {
                              const val = parseInt(e.target.value) || 0;
                              setForm((f) => {
                                const newStock = { ...(f.variant_stock || {}), [v.key]: val };
                                const totalQty = Object.values(newStock).reduce((sum, q) => sum + q, 0);
                                return {
                                  ...f,
                                  variant_stock: newStock,
                                  stock_quantity: totalQty,
                                  stock_status: totalQty === 0
                                    ? (f.stock_status !== "Arriving Soon" && f.stock_status !== "Available on Order" ? "Out of Stock" : f.stock_status)
                                    : (totalQty === 1 ? "1 left" : totalQty === 2 ? "2 left" : totalQty === 3 ? "3 left" : "In Stock")
                                };
                              });
                            }}
                            className="w-20 border border-gray-300 rounded px-2.5 py-1 text-xs text-right focus:outline-none focus:border-gray-500 font-semibold disabled:bg-gray-100 disabled:text-gray-500 disabled:cursor-not-allowed"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1.5">Description</label>
                <textarea
                  rows={3}
                  value={form.description || ""}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-gray-500 resize-none"
                  placeholder="Product description..."
                />
              </div>

              {/* Images */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="block text-xs font-semibold text-gray-600">Product Images</label>
                  <span className="text-[10px] text-gray-400">First image is primary (thumbnail)</span>
                </div>

                <div className="flex flex-wrap gap-2 mb-3">
                  {form.images.map((img, i) => (
                    <div
                      key={i}
                      className={`relative w-20 h-20 rounded-lg border overflow-hidden group bg-gray-50 ${
                        i === 0 ? "border-primary ring-2 ring-primary/20" : "border-gray-200"
                      }`}
                    >
                      <img
                        src={img}
                        alt=""
                        className="w-full h-full object-contain p-1"
                        onError={(e) => {
                          (e.target as HTMLElement).style.opacity = "0.3";
                        }}
                      />

                      {/* Primary badge */}
                      {i === 0 && (
                        <span className="absolute top-1 left-1 bg-primary text-primary-foreground text-[8px] font-bold px-1.5 py-0.5 rounded shadow">
                          Primary
                        </span>
                      )}

                      {/* Overlay actions */}
                      <div className="absolute inset-0 bg-black/60 flex items-center justify-center gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
                        {i !== 0 && (
                          <button
                            type="button"
                            title="Set as primary image"
                            onClick={() => setPrimaryImage(i)}
                            className="p-1 bg-white/20 hover:bg-white/40 text-white rounded transition-colors"
                          >
                            <Star className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          title="Delete image"
                          onClick={() => removeImage(i)}
                          className="p-1 bg-red-600 hover:bg-red-700 text-white rounded transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}

                  {form.images.length === 0 && (
                    <div className="w-20 h-20 rounded-lg border-2 border-dashed border-gray-300 flex flex-col items-center justify-center text-gray-400">
                      <ImageIcon className="w-6 h-6 mb-1" />
                      <span className="text-[9px]">No image</span>
                    </div>
                  )}
                </div>

                <div className="flex gap-2 mb-2">
                  <input
                    type="url"
                    value={imageUrl}
                    onChange={(e) => setImageUrl(e.target.value)}
                    className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-gray-500"
                    placeholder="Paste image URL (e.g. https://...)..."
                    onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addImageUrl())}
                  />
                  <Button type="button" variant="outline" size="sm" onClick={addImageUrl}>Add URL</Button>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={handleImageFileUpload}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploadingImage}
                    className="gap-2"
                  >
                    {uploadingImage ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                    {uploadingImage ? uploadProgressText || "Uploading..." : "Upload from Device"}
                  </Button>
                  <span className="text-xs text-gray-400">
                    Supports selecting multiple files (JPG, PNG, WebP)
                  </span>
                </div>
              </div>

              {/* Specifications */}
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-2">Specifications</label>
                {Object.entries(form.specifications).map(([k, v]) => (
                  <div key={k} className="flex items-center gap-2 mb-1.5">
                    <span className="text-xs font-medium text-gray-700 w-32 shrink-0">{k}</span>
                    <span className="text-xs text-gray-600 flex-1">{v}</span>
                    <button type="button" onClick={() => removeSpec(k)} className="text-red-400 hover:text-red-600">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
                <div className="flex gap-2 mt-2">
                  <input
                    type="text"
                    value={specKey}
                    onChange={(e) => setSpecKey(e.target.value)}
                    className="flex-1 border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:border-gray-500"
                    placeholder="Key (e.g. Frame)"
                  />
                  <input
                    type="text"
                    value={specValue}
                    onChange={(e) => setSpecValue(e.target.value)}
                    className="flex-1 border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:border-gray-500"
                    placeholder="Value (e.g. Carbon)"
                  />
                  <Button type="button" variant="outline" size="sm" onClick={addSpec}>Add</Button>
                </div>
              </div>

              <div className="flex gap-3 pt-2 border-t border-gray-100">
                <Button type="submit" disabled={submitting} className="flex-1 gap-2">
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  {editingId ? "Update Product" : "Create Product"}
                </Button>
                <Button type="button" variant="outline" onClick={closeForm}>Cancel</Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Products List */}
      {loading ? (
        <div className="flex items-center justify-center py-16 text-gray-400">
          <Loader2 className="w-6 h-6 animate-spin mr-2" /> Loading products...
        </div>
      ) : filteredProducts.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-gray-400 border-2 border-dashed border-gray-200 rounded-xl">
          <Package className="w-10 h-10 mb-3 opacity-50" />
          {search || typeFilter !== "all" ? (
            <>
              <p className="font-medium">No products match your search</p>
              <p className="text-sm mt-1">Try a different name, brand, or filter</p>
            </>
          ) : (
            <>
              <p className="font-medium">No products yet</p>
              <p className="text-sm mt-1">Click "Add Product" to create your first product</p>
            </>
          )}
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200">
                  <th className="text-left p-4 font-semibold text-gray-600 text-xs uppercase tracking-wide">Product</th>
                  <th className="text-left p-4 font-semibold text-gray-600 text-xs uppercase tracking-wide">Type</th>
                  <th className="text-left p-4 font-semibold text-gray-600 text-xs uppercase tracking-wide">Price</th>
                  <th className="text-left p-4 font-semibold text-gray-600 text-xs uppercase tracking-wide">Stock</th>
                  <th className="text-left p-4 font-semibold text-gray-600 text-xs uppercase tracking-wide">Status</th>
                  <th className="text-right p-4 font-semibold text-gray-600 text-xs uppercase tracking-wide">Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredProducts.map((p) => {
                  const primaryImg = getPrimaryProductImage(p);
                  return (
                    <tr key={p.id} className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
                      <td className="p-4">
                        <div className="flex items-center gap-3">
                          {primaryImg ? (
                            <img
                              src={primaryImg}
                              alt={p.name}
                              className="w-10 h-10 rounded-lg object-contain bg-gray-50 border border-gray-200 p-0.5"
                              onError={(e) => {
                                (e.target as HTMLElement).style.display = "none";
                              }}
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-lg bg-gray-100 flex items-center justify-center text-gray-400">
                              <Package className="w-5 h-5" />
                            </div>
                          )}
                          <div>
                            <p className="font-semibold text-gray-900">
                              {p.name}
                              {p.is_active === false && (
                                <span className="ml-2 align-middle text-[10px] font-semibold uppercase bg-gray-200 text-gray-700 px-1.5 py-0.5 rounded">Unpublished</span>
                              )}
                            </p>
                            <p className="text-xs text-gray-500">
                              {p.brand} ·{" "}
                              {CATEGORIES_BY_TYPE[p.type]?.find((c) => c.key === p.category)?.label ?? p.category}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="p-4">
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-50 text-blue-700 capitalize">
                          {p.type}
                        </span>
                      </td>
                      <td className="p-4">
                        <span className="font-semibold text-gray-900">₹{p.price.toLocaleString()}</span>
                        {p.original_price && (
                          <span className="text-xs text-gray-400 line-through ml-1">
                            ₹{p.original_price.toLocaleString()}
                          </span>
                        )}
                      </td>
                      <td className="p-4 text-gray-700">{p.stock_quantity}</td>
                      <td className="p-4">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                            p.stock_status === "In Stock" || p.stock_status === "In stock"
                              ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                              : p.stock_status === "1 left" ||
                                p.stock_status === "2 left" ||
                                p.stock_status === "3 left" ||
                                p.stock_status === "Limited Stock"
                              ? "bg-amber-50 text-amber-700 border border-amber-200 font-bold"
                              : p.stock_status === "Arriving Soon" || p.stock_status === "Available on Order"
                              ? "bg-sky-50 text-sky-700 border border-sky-200"
                              : "bg-red-50 text-red-700 border border-red-200"
                          }`}
                        >
                          {p.stock_status || "In Stock"}
                        </span>
                      </td>
                      <td className="p-4 text-right">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            onClick={() => openAdjust(p)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-emerald-600 hover:bg-emerald-50 border border-emerald-200 transition-colors"
                          >
                            <PackagePlus className="w-3.5 h-3.5" /> Adjust Stock
                          </button>
                          <button
                            onClick={() => openHistory(p)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-gray-600 hover:bg-gray-50 border border-gray-200 transition-colors"
                          >
                            <History className="w-3.5 h-3.5" /> History
                          </button>
                          <button
                            onClick={() => openEdit(p)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-blue-600 hover:bg-blue-50 border border-blue-200 transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" /> Edit
                          </button>
                          <button
                            onClick={() => handleDelete(p.id!)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-red-600 hover:bg-red-50 border border-red-200 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" /> Remove
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Adjust Stock Dialog */}
      {adjustingProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md">
            <div className="flex items-center justify-between p-5 border-b border-gray-200">
              <h3 className="font-bold text-gray-900 text-base flex items-center gap-2">
                <PackagePlus className="w-5 h-5 text-emerald-600" />
                Adjust Stock
              </h3>
              <button onClick={closeAdjust} className="text-gray-400 hover:text-gray-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleAdjustStock} className="p-5 space-y-4">
              <p className="text-sm text-gray-600">
                {adjustingProduct.brand} {adjustingProduct.name}
                <span className="block text-xs text-gray-400 mt-0.5">
                  Current total: {adjustingProduct.stock_quantity}
                </span>
              </p>

              {Object.keys(adjustingProduct.variant_stock || {}).length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1.5">Variant *</label>
                  <select
                    required
                    value={adjustVariantKey}
                    onChange={(e) => setAdjustVariantKey(e.target.value)}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-gray-500 bg-white"
                  >
                    {Object.entries(adjustingProduct.variant_stock || {}).map(([key, qty]) => (
                      <option key={key} value={key}>
                        {key} (currently {qty})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1.5">Quantity change *</label>
                  <input
                    type="number"
                    required
                    value={adjustDelta}
                    onChange={(e) => setAdjustDelta(e.target.value)}
                    placeholder="e.g. 10 or -2"
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-gray-500"
                  />
                  <p className="text-[10px] text-gray-500 mt-1">Positive to add, negative to remove.</p>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1.5">Reason *</label>
                  <select
                    required
                    value={adjustReason}
                    onChange={(e) => setAdjustReason(e.target.value as AdjustStockReason)}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-gray-500 bg-white"
                  >
                    {ADJUST_STOCK_REASONS.map((r) => (
                      <option key={r.value} value={r.value}>{r.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1.5">Note (optional)</label>
                <input
                  type="text"
                  value={adjustNote}
                  onChange={(e) => setAdjustNote(e.target.value)}
                  placeholder="e.g. invoice #, supplier, reason detail"
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-gray-500"
                />
              </div>

              <div className="flex gap-3 pt-2 border-t border-gray-100">
                <Button type="submit" disabled={adjustSubmitting} className="flex-1 gap-2">
                  {adjustSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  Confirm Adjustment
                </Button>
                <Button type="button" variant="outline" onClick={closeAdjust}>Cancel</Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Stock History Dialog */}
      {historyProduct && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 overflow-y-auto py-8">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg mx-4 my-auto max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between p-5 border-b border-gray-200 shrink-0">
              <h3 className="font-bold text-gray-900 text-base flex items-center gap-2">
                <ClipboardList className="w-5 h-5 text-gray-600" />
                Stock History - {historyProduct.brand} {historyProduct.name}
              </h3>
              <button onClick={closeHistory} className="text-gray-400 hover:text-gray-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto flex-1">
              {historyLoading ? (
                <div className="flex items-center justify-center py-10 text-gray-400">
                  <Loader2 className="w-5 h-5 animate-spin mr-2" /> Loading history...
                </div>
              ) : historyRows.length === 0 ? (
                <p className="text-sm text-gray-500 py-6 text-center">No stock movements recorded yet.</p>
              ) : (
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-gray-500 border-b border-gray-200">
                      <th className="py-2 pr-2 font-semibold">When</th>
                      <th className="py-2 pr-2 font-semibold">Reason</th>
                      <th className="py-2 pr-2 font-semibold">Variant</th>
                      <th className="py-2 pr-2 font-semibold text-right">Change</th>
                      <th className="py-2 font-semibold">Note</th>
                    </tr>
                  </thead>
                  <tbody>
                    {historyRows.map((m) => (
                      <tr key={m.id} className="border-b border-gray-100">
                        <td className="py-2 pr-2 text-gray-500 whitespace-nowrap">
                          {new Date(m.created_at).toLocaleString()}
                        </td>
                        <td className="py-2 pr-2 text-gray-700">{stockMovementReasonLabel(m.reason)}</td>
                        <td className="py-2 pr-2 text-gray-500">{m.variant_key || "-"}</td>
                        <td className={`py-2 pr-2 text-right font-semibold ${m.delta > 0 ? "text-emerald-600" : "text-red-600"}`}>
                          {m.delta > 0 ? "+" : ""}{m.delta}
                        </td>
                        <td className="py-2 text-gray-500">{m.note || "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <div className="p-4 bg-gray-50 border-t border-gray-200 flex justify-end shrink-0">
              <Button onClick={closeHistory}>Close</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ProductsManagement;
