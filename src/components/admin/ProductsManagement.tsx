import { useState, useEffect, useRef, useMemo } from "react";
import { supabase, DbProduct } from "@/lib/supabase";
import { uploadFileToSupabase } from "@/lib/upload";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Plus, Trash2, X, Upload, Loader2, Package, Image as ImageIcon, Pencil, Search } from "lucide-react";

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
  ],
};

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
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [customSize, setCustomSize] = useState("");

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

  const handleQuantityChange = (qty: number) => {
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
  }, [products, search, typeFilter]);

  useEffect(() => {
    fetchProducts();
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
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImage(true);
    try {
      const imageUrl = await uploadFileToSupabase(file, "products");
      setForm((f) => ({ ...f, images: [...f.images, imageUrl] }));
      toast.success("Image uploaded successfully");
    } catch (err: any) {
      console.error(err);
      toast.error("Image upload failed.");
    } finally {
      setUploadingImage(false);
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
    setForm({
      name: p.name,
      brand: p.brand,
      category: p.category,
      type: p.type,
      price: p.price,
      original_price: p.original_price,
      description: p.description || "",
      images: p.images,
      specifications: p.specifications,
      stock_quantity: p.stock_quantity,
      stock_status: p.stock_status,
      tag: p.tag || "",
      size: p.size || "",
      color: p.color || "",
      is_active: p.is_active ?? true,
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
      toast.error("Please fill all required fields.");
      return;
    }
    setSubmitting(true);
    const payload = { ...form, tag: form.tag || null, original_price: form.original_price || null };

    if (editingId) {
      const { error } = await supabase.from("db_products").update(payload).eq("id", editingId);
      if (error) {
        toast.error("Failed to update product");
      } else {
        toast.success("Product updated successfully");
        setProducts((prev) => prev.map((p) => p.id === editingId ? { ...p, ...payload } : p));
        closeForm();
      }
    } else {
      const { error } = await supabase.from("db_products").insert([payload]);
      if (error) {
        toast.error("Failed to create product");
      } else {
        toast.success("Product created successfully");
        closeForm();
        fetchProducts();
      }
    }
    setSubmitting(false);
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Delete this product?")) return;
    const { error } = await supabase.from("db_products").delete().eq("id", id);
    if (error) toast.error("Failed to delete product");
    else {
      toast.success("Product deleted");
      setProducts((p) => p.filter((pr) => pr.id !== id));
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">Products</h2>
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
        </div>
      </div>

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

                {/* Color */}
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1.5">Color</label>
                  <input
                    type="text"
                    value={form.color || ""}
                    onChange={(e) => setForm((f) => ({ ...f, color: e.target.value }))}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-gray-500"
                    placeholder="e.g. Matte Black / Red"
                  />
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
                    <span className="text-[10px] text-gray-500">Auto-updates availability</span>
                  </div>
                  <input
                    type="number"
                    min={0}
                    value={form.stock_quantity}
                    onChange={(e) => handleQuantityChange(parseInt(e.target.value) || 0)}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm font-semibold focus:outline-none focus:border-gray-500 bg-white"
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
                <label className="block text-xs font-semibold text-gray-600 mb-2">Product Images</label>
                <div className="flex flex-wrap gap-2 mb-3">
                  {form.images.map((img, i) => (
                    <div key={i} className="relative w-16 h-16 rounded-lg border border-gray-200 overflow-hidden group">
                      <img src={img} alt="" className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={() => removeImage(i)}
                        className="absolute inset-0 bg-black/50 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                      >
                        <X className="w-4 h-4 text-white" />
                      </button>
                    </div>
                  ))}
                  {form.images.length === 0 && (
                    <div className="w-16 h-16 rounded-lg border-2 border-dashed border-gray-300 flex items-center justify-center text-gray-400">
                      <ImageIcon className="w-6 h-6" />
                    </div>
                  )}
                </div>
                <div className="flex gap-2 mb-2">
                  <input
                    type="url"
                    value={imageUrl}
                    onChange={(e) => setImageUrl(e.target.value)}
                    className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-gray-500"
                    placeholder="Paste image URL..."
                    onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addImageUrl())}
                  />
                  <Button type="button" variant="outline" size="sm" onClick={addImageUrl}>Add URL</Button>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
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
                    Upload File
                  </Button>
                  <span className="text-xs text-gray-400">Upload image from device</span>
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
                {filteredProducts.map((p) => (
                  <tr key={p.id} className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
                    <td className="p-4">
                      <div className="flex items-center gap-3">
                        {p.images[0] ? (
                          <img src={p.images[0]} alt={p.name} className="w-10 h-10 rounded-lg object-cover border border-gray-200" />
                        ) : (
                          <div className="w-10 h-10 rounded-lg bg-gray-100 flex items-center justify-center text-gray-400">
                            <Package className="w-5 h-5" />
                          </div>
                        )}
                        <div>
                          <p className="font-semibold text-gray-900">{p.name}</p>
                          <p className="text-xs text-gray-500">{p.brand} · {CATEGORIES_BY_TYPE[p.type]?.find(c => c.key === p.category)?.label ?? p.category}</p>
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
                        <span className="text-xs text-gray-400 line-through ml-1">₹{p.original_price.toLocaleString()}</span>
                      )}
                    </td>
                    <td className="p-4 text-gray-700">{p.stock_quantity}</td>
                    <td className="p-4">
                      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                        p.stock_status === "In Stock" || p.stock_status === "In stock"
                          ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                          : p.stock_status === "1 left" || p.stock_status === "2 left" || p.stock_status === "3 left" || p.stock_status === "Limited Stock"
                          ? "bg-amber-50 text-amber-700 border border-amber-200 font-bold"
                          : p.stock_status === "Arriving Soon" || p.stock_status === "Available on Order"
                          ? "bg-sky-50 text-sky-700 border border-sky-200"
                          : "bg-red-50 text-red-700 border border-red-200"
                      }`}>
                        {p.stock_status || "In Stock"}
                      </span>
                    </td>
                    <td className="p-4 text-right">
                      <div className="flex items-center justify-end gap-2">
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
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

export default ProductsManagement;
