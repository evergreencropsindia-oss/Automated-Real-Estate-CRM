"use client";

import { Fragment, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  ChevronDown,
  ChevronUp,
  Layers3,
  LoaderCircle,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  CATEGORY_TYPES,
  PROPERTY_CATEGORIES,
  type PaymentMilestone,
} from "@/lib/model";
import { inr } from "@/lib/finance-model";
import { UNIT_STATUSES, type UnitStatus } from "@/lib/units-model";
import {
  computeUnitListPrice,
  DEFAULT_AMENITY_OPTIONS,
  DEFAULT_PAYMENT_MILESTONES,
  floorsToFloorPlan,
  generateFloorRows,
  generateFloorUnits,
  PROPERTY_PRESET_IMAGES,
  UNIT_FACING_OPTIONS,
  type FloorDraft,
  type UnitDefaults,
  type UnitDraft,
} from "@/lib/unit-wizard";
import { useCRM } from "../context";
import { Modal } from "../ui";

const STEPS = [
  { num: 1, label: "Property info", sub: "Category, RERA & terms" },
  { num: 2, label: "Floor count", sub: "Auto-generate floors" },
  { num: 3, label: "Units per floor", sub: "Preview unit chips" },
  { num: 4, label: "Configure & save", sub: "Attributes, pricing & sales" },
] as const;

export default function AddPropertyWizard({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated?: (propertyId: number) => void;
}) {
  const { data, act, busy } = useCRM();
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [error, setError] = useState("");

  // Step 1 state
  const [category, setCategory] = useState<string>("Residential");
  const [type, setType] = useState<string>(CATEGORY_TYPES.Residential[0]);
  const [name, setName] = useState("");
  const [projectName, setProjectName] = useState("");
  const [location, setLocation] = useState("");
  const [city, setCity] = useState(data.business.city || "Pune");
  const [developerId, setDeveloperId] = useState("");
  const [reraNumber, setReraNumber] = useState("");
  const [phase, setPhase] = useState("");
  const [defaultTower, setDefaultTower] = useState("A");
  const [possession, setPossession] = useState("");
  const [price, setPrice] = useState("");
  const [area, setArea] = useState("");
  const [carpetArea, setCarpetArea] = useState("");
  const [beds, setBeds] = useState("2");
  const [baths, setBaths] = useState("2");
  const [description, setDescription] = useState("");
  const [imagePreset, setImagePreset] = useState<string>(
    PROPERTY_PRESET_IMAGES[0],
  );
  const [amenities, setAmenities] = useState<string[]>([
    "Clubhouse",
    "24x7 security",
    "Covered parking",
  ]);
  const [customAmenity, setCustomAmenity] = useState("");
  const [paymentMilestones, setPaymentMilestones] = useState<PaymentMilestone[]>(
    () => DEFAULT_PAYMENT_MILESTONES.map((m) => ({ ...m })),
  );

  // Step 2 & 3 state
  const [totalFloors, setTotalFloors] = useState(3);
  const [totalFloorsInput, setTotalFloorsInput] = useState("3");
  const [startFromGround, setStartFromGround] = useState(false);
  const [bulkFloorCount, setBulkFloorCount] = useState("4");
  const [floors, setFloors] = useState<FloorDraft[]>(() =>
    generateFloorRows(3, [], false, "A", 4),
  );
  const [units, setUnits] = useState<UnitDraft[]>(() => {
    const initFloors = generateFloorRows(3, [], false, "A", 4);
    const defaults: UnitDefaults = {
      category: "Residential",
      type: CATEGORY_TYPES.Residential[0],
      config: "2 BHK",
      carpetSqft: 750,
      superBuiltupArea: 980,
      facing: "East",
      basePrice: 7500000,
      floorRisePerFloor: 50000,
      plcAmount: 0,
      otherCharges: 0,
      status: "Available",
      amenities: ["Clubhouse", "24x7 security", "Covered parking"],
      paymentMilestones: DEFAULT_PAYMENT_MILESTONES.map((m) => ({ ...m })),
    };
    return initFloors.flatMap((fl) => generateFloorUnits(fl, defaults, []));
  });

  // Step 4 template toolbar & expanded detail rows
  const [template, setTemplate] = useState({
    config: "2 BHK",
    carpetSqft: "750",
    superBuiltupArea: "980",
    facing: "East",
    basePrice: "7500000",
    floorRise: "",
    plcAmount: "0",
    otherCharges: "0",
    status: "Available" as UnitStatus,
  });
  const [templateTouched, setTemplateTouched] = useState(false);
  const [editedUnitKeys, setEditedUnitKeys] = useState<Set<string>>(
    () => new Set(),
  );
  const [editedFloorIndices, setEditedFloorIndices] = useState<Set<number>>(
    () => new Set(),
  );
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});

  function buildStep1Defaults(
    overrides: Partial<{
      category: string;
      type: string;
      beds: string;
      price: string;
      area: string;
      carpetArea: string;
      description: string;
      amenities: string[];
      paymentMilestones: PaymentMilestone[];
    }> = {},
  ): UnitDefaults {
    const cat = overrides.category ?? category;
    const tp = overrides.type ?? type;
    const bd = overrides.beds ?? beds;
    const pr = overrides.price ?? price;
    const ar = overrides.area ?? area;
    const ca = overrides.carpetArea ?? carpetArea;
    const desc = overrides.description ?? description;
    const ams = overrides.amenities ?? amenities;
    const pms = overrides.paymentMilestones ?? paymentMilestones;

    return {
      category: cat,
      type: tp,
      config:
        cat === "Residential" && Number(bd) > 0 ? `${bd} BHK` : tp,
      carpetSqft: ca !== "" ? Math.max(0, Number(ca) || 0) : 750,
      superBuiltupArea: ar !== "" ? Math.max(0, Number(ar) || 0) : 980,
      facing: template.facing || "East",
      basePrice: pr !== "" ? Math.max(0, Number(pr) || 0) : 7500000,
      floorRisePerFloor: 50000,
      plcAmount: Number(template.plcAmount) || 0,
      otherCharges: Number(template.otherCharges) || 0,
      status: "Available",
      description: desc.trim(),
      amenities: [...ams],
      paymentMilestones: pms.map((m) => ({ ...m })),
    };
  }

  const currentDefaults = useMemo<UnitDefaults>(
    () => buildStep1Defaults(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      category,
      type,
      template.facing,
      template.plcAmount,
      template.otherCharges,
      beds,
      carpetArea,
      area,
      price,
      description,
      amenities,
      paymentMilestones,
    ],
  );

  function syncUntouchedUnits(
    floorsToUse: FloorDraft[],
    defaults: UnitDefaults,
  ) {
    const nextAmenities = [...(defaults.amenities || [])];
    const nextMilestones = (defaults.paymentMilestones || []).map((m) => ({
      ...m,
    }));
    setUnits((prev) => {
      const editedOnly = prev
        .filter((u) => editedUnitKeys.has(u.key))
        .map((u) => ({
          ...u,
          amenities: [...nextAmenities],
          paymentMilestones: nextMilestones.map((m) => ({ ...m })),
        }));
      return floorsToUse.flatMap((fl) =>
        generateFloorUnits(fl, defaults, editedOnly),
      );
    });
  }

  function syncTemplateFromDefaults(defaults: UnitDefaults) {
    if (templateTouched) return;
    setTemplate((prev) => ({
      ...prev,
      config: defaults.config || prev.config,
      carpetSqft: String(defaults.carpetSqft ?? 750),
      superBuiltupArea: String(defaults.superBuiltupArea ?? 980),
      basePrice: String(defaults.basePrice ?? 7500000),
    }));
  }

  function rebuildUnits(
    nextFloors: FloorDraft[],
    currentUnits: UnitDraft[],
    defaults: UnitDefaults = currentDefaults,
  ) {
    return nextFloors.flatMap((fl) =>
      generateFloorUnits(fl, defaults, currentUnits),
    );
  }

  function handleTotalFloorsChange(nextTotal: number, nextGround = startFromGround) {
    const clamped = Math.min(100, Math.max(1, Math.round(nextTotal || 1)));
    setTotalFloors(clamped);
    setStartFromGround(nextGround);
    const nextFloors = generateFloorRows(
      clamped,
      floors,
      nextGround,
      defaultTower,
      Math.max(0, Math.min(50, Math.floor(Number(bulkFloorCount) || 2))),
    );
    setFloors(nextFloors);
    setUnits((prev) => rebuildUnits(nextFloors, prev, buildStep1Defaults()));
  }

  function updateFloor(idx: number, patch: Partial<FloorDraft>) {
    if (patch.tower !== undefined) {
      setEditedFloorIndices((prev) => {
        const next = new Set(prev);
        next.add(idx);
        return next;
      });
    }
    const nextFloors = floors.map((fl) =>
      fl.floorIndex === idx ? { ...fl, ...patch } : fl,
    );
    setFloors(nextFloors);
    setUnits((prev) => rebuildUnits(nextFloors, prev, buildStep1Defaults()));
  }

  function applyUnitCountToAllFloors(countVal: number) {
    const safe = Math.min(50, Math.max(0, Math.floor(countVal || 0)));
    const nextFloors = floors.map((fl) => ({ ...fl, unitCount: safe }));
    setFloors(nextFloors);
    setUnits((prev) => rebuildUnits(nextFloors, prev, buildStep1Defaults()));
  }

  function updateUnit(key: string, patch: Partial<UnitDraft>) {
    setEditedUnitKeys((prev) => {
      if (prev.has(key)) return prev;
      const next = new Set(prev);
      next.add(key);
      return next;
    });
    setUnits((prev) =>
      prev.map((u) => {
        if (u.key !== key) return u;
        const merged = { ...u, ...patch };
        if (
          patch.basePrice !== undefined ||
          patch.floorRise !== undefined ||
          patch.plcAmount !== undefined ||
          patch.otherCharges !== undefined
        ) {
          merged.listPrice = computeUnitListPrice(merged);
          if (!merged.agreementValue || merged.agreementValue === u.listPrice) {
            merged.agreementValue = merged.listPrice;
          }
        }
        return merged;
      }),
    );
  }

  function applyTemplateToScope(floorIndex?: number) {
    const base = Math.max(0, Number(template.basePrice) || 0);
    const keepFloorRise = template.floorRise.trim() === "";
    const templateRise = Math.max(0, Number(template.floorRise) || 0);
    const plc = Math.max(0, Number(template.plcAmount) || 0);
    const other = Math.max(0, Number(template.otherCharges) || 0);
    setEditedUnitKeys((prev) => {
      const next = new Set(prev);
      for (const u of units) {
        if (floorIndex === undefined || u.floorIndex === floorIndex) {
          next.add(u.key);
        }
      }
      return next;
    });
    setUnits((prev) =>
      prev.map((u) => {
        if (floorIndex !== undefined && u.floorIndex !== floorIndex) return u;
        const floorRise = keepFloorRise ? u.floorRise : templateRise;
        const listPrice = computeUnitListPrice({
          basePrice: base,
          floorRise,
          plcAmount: plc,
          otherCharges: other,
        });
        return {
          ...u,
          config: template.config,
          carpetSqft: Math.max(0, Number(template.carpetSqft) || 0),
          superBuiltupArea: Math.max(0, Number(template.superBuiltupArea) || 0),
          facing: template.facing,
          basePrice: base,
          floorRise,
          plcAmount: plc,
          otherCharges: other,
          listPrice,
          status: template.status,
          agreementValue: listPrice,
        };
      }),
    );
  }

  function toggleAmenity(label: string) {
    const nextAmenities = amenities.includes(label)
      ? amenities.filter((a) => a !== label)
      : [...amenities, label];
    setAmenities(nextAmenities);
    syncUntouchedUnits(
      floors,
      buildStep1Defaults({ amenities: nextAmenities }),
    );
  }

  function addCustomAmenity() {
    const trimmed = customAmenity.trim();
    if (!trimmed) return;
    if (!amenities.includes(trimmed)) {
      const nextAmenities = [...amenities, trimmed];
      setAmenities(nextAmenities);
      syncUntouchedUnits(
        floors,
        buildStep1Defaults({ amenities: nextAmenities }),
      );
    }
    setCustomAmenity("");
  }

  const totalUnits = units.length;
  const milestonePctTotal = paymentMilestones.reduce(
    (s, m) => s + (Number(m.percentage) || 0),
    0,
  );

  const openLeads = useMemo(
    () =>
      data.leads.filter((l) => !["Deal closed", "Cancelled"].includes(l.stage)),
    [data.leads],
  );

  function validateStep(targetStep: number): string | null {
    if (targetStep >= 1) {
      if (!name.trim()) return "Enter a property / project name.";
      if (!location.trim()) return "Enter a neighborhood / locality.";
      if (!city.trim()) return "Enter a city.";
    }
    if (targetStep >= 2) {
      const trimmedFloors = totalFloorsInput.trim();
      const parsedFloors = Number(trimmedFloors);
      if (
        trimmedFloors === "" ||
        !Number.isFinite(parsedFloors) ||
        parsedFloors < 1 ||
        parsedFloors > 100 ||
        totalFloors < 1 ||
        totalFloors > 100
      ) {
        return "Total floors must be between 1 and 100.";
      }
    }
    if (targetStep >= 3) {
      if (totalUnits < 1) {
        return "Generate at least 1 unit across your floors before proceeding.";
      }
      if (totalUnits > 500) {
        return "Maximum 500 units can be created in a single wizard batch.";
      }
    }
    if (targetStep >= 4) {
      const seen = new Set<string>();
      for (const u of units) {
        if (!u.unitNo.trim()) {
          return `Floor ${u.floor}: every unit needs a unit number.`;
        }
        const dup = `${u.tower.trim().toLowerCase()}::${u.unitNo.trim().toLowerCase()}`;
        if (seen.has(dup)) {
          return `Duplicate unit number ${u.unitNo}${u.tower ? ` in Tower ${u.tower}` : ""}.`;
        }
        seen.add(dup);
        if (
          (u.status === "Booked" || u.status === "Sold") &&
          !u.clientId &&
          !u.buyerLeadId
        ) {
          return `Unit ${u.unitNo} (${u.status}) requires a Buyer Client or Lead.`;
        }
      }
    }
    return null;
  }

  function navigateToStep(targetStep: 1 | 2 | 3 | 4) {
    setError("");
    if (targetStep > step) {
      const issue = validateStep(step);
      if (issue) {
        setError(issue);
        return;
      }
      if (step === 1) {
        const nextDefaults = buildStep1Defaults();
        syncUntouchedUnits(floors, nextDefaults);
        syncTemplateFromDefaults(nextDefaults);
      }
    }
    setStep(targetStep);
  }

  function goNext() {
    if (step < 4) {
      navigateToStep((step + 1) as 1 | 2 | 3 | 4);
    }
  }

  async function handleSubmit() {
    setError("");
    const issue = validateStep(4);
    if (issue) {
      setError(issue);
      return;
    }

    const res = await act("property.createWithUnits", {
      property: {
        name: name.trim(),
        projectName: projectName.trim() || name.trim(),
        category,
        type,
        location: location.trim(),
        city: city.trim(),
        developerId: developerId ? Number(developerId) : null,
        reraNumber: reraNumber.trim().toUpperCase(),
        phase: phase.trim(),
        possession: possession.trim(),
        price: Number(price) || 0,
        beds: Number(beds) || 0,
        baths: Number(baths) || 0,
        area: Number(area) || 0,
        carpetArea: Number(carpetArea) || 0,
        description: description.trim(),
        image: imagePreset,
        available: true,
        totalFloors,
        amenities,
        paymentMilestones,
        floorPlan: floorsToFloorPlan(floors),
      },
      units: units.map((u) => ({
        unitNo: u.unitNo.trim(),
        tower: u.tower.trim(),
        floor: u.floor.trim(),
        category: u.category,
        type: u.type,
        config: u.config.trim(),
        carpetSqft: u.carpetSqft,
        superBuiltupArea: u.superBuiltupArea,
        facing: u.facing,
        basePrice: u.basePrice,
        floorRise: u.floorRise,
        plcAmount: u.plcAmount,
        otherCharges: u.otherCharges,
        listPrice: u.listPrice,
        status: u.status,
        description: u.description,
        amenities: u.amenities,
        paymentMilestones: u.paymentMilestones,
        notes: u.notes,
        buyerLeadId: u.buyerLeadId,
        clientId: u.clientId,
        agreementValue: u.agreementValue || u.listPrice || 0,
        holdExpiresAt: u.holdExpiresAt || undefined,
      })),
    });

    if (res.ok) {
      onClose();
      if (res.id) onCreated?.(res.id);
    } else {
      setError(res.message || "Could not create property and units.");
    }
  }

  return (
    <Modal
      title="Add Property & Units"
      subtitle="4-step guided workflow: basic details → floor count → units per floor → per-unit sales configuration."
      onClose={onClose}
      className="wizard-modal"
    >
      <div className="wizard-stepper" role="tablist" aria-label="Wizard steps">
        {STEPS.map((s) => (
          <button
            key={s.num}
            type="button"
            className={`wizard-step-pill ${step === s.num ? "active" : step > s.num ? "done" : ""}`}
            onClick={() => navigateToStep(s.num)}
          >
            <span className="wizard-step-num">
              {step > s.num ? <Check size={12} /> : s.num}
            </span>
            <span>
              <small>Step {s.num}</small>
              <b>{s.label}</b>
            </span>
          </button>
        ))}
      </div>

      <div className="modal-body form-body">
        {step === 1 && (
          <div>
            <div className="form-grid">
              <label className="field">
                Category <em>*</em>
                <select
                  value={category}
                  onChange={(e) => {
                    const nextCat = e.target.value;
                    const nextType = (CATEGORY_TYPES[nextCat] ?? ["Apartment"])[0];
                    setCategory(nextCat);
                    setType(nextType);
                    const nextDefaults = buildStep1Defaults({
                      category: nextCat,
                      type: nextType,
                    });
                    syncUntouchedUnits(floors, nextDefaults);
                    syncTemplateFromDefaults(nextDefaults);
                  }}
                >
                  {PROPERTY_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                Property type <em>*</em>
                <select
                  value={type}
                  onChange={(e) => {
                    const nextType = e.target.value;
                    setType(nextType);
                    const nextDefaults = buildStep1Defaults({ type: nextType });
                    syncUntouchedUnits(floors, nextDefaults);
                    syncTemplateFromDefaults(nextDefaults);
                  }}
                >
                  {(CATEGORY_TYPES[category] ?? ["Apartment"]).map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                Property / Project name <em>*</em>
                <input
                  required
                  maxLength={120}
                  placeholder="e.g. Emerald Crest Towers"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <label className="field">
                Project grouping name
                <input
                  maxLength={160}
                  placeholder="Defaults to property name"
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                />
              </label>
              <label className="field">
                Locality / Neighborhood <em>*</em>
                <input
                  required
                  maxLength={100}
                  placeholder="e.g. Baner"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                />
              </label>
              <label className="field">
                City <em>*</em>
                <input
                  required
                  maxLength={100}
                  placeholder="e.g. Pune"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                />
              </label>
              <label className="field">
                Developer partner
                <select
                  value={developerId}
                  onChange={(e) => setDeveloperId(e.target.value)}
                >
                  <option value="">Not linked</option>
                  {data.operations.developers.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                RERA registration no.
                <input
                  maxLength={60}
                  placeholder="e.g. P52100047656"
                  value={reraNumber}
                  onChange={(e) => setReraNumber(e.target.value)}
                />
              </label>
              <label className="field">
                Phase
                <input
                  maxLength={60}
                  placeholder="e.g. Phase 1"
                  value={phase}
                  onChange={(e) => setPhase(e.target.value)}
                />
              </label>
              <label className="field">
                Default Tower / Wing
                <input
                  maxLength={40}
                  placeholder="e.g. A"
                  value={defaultTower}
                  onChange={(e) => {
                    const nextTower = e.target.value;
                    setDefaultTower(nextTower);
                    const nextFloors = floors.map((fl) =>
                      editedFloorIndices.has(fl.floorIndex)
                        ? fl
                        : { ...fl, tower: nextTower },
                    );
                    setFloors(nextFloors);
                    syncUntouchedUnits(nextFloors, buildStep1Defaults());
                  }}
                />
              </label>
              <label className="field">
                Possession timeline
                <input
                  maxLength={60}
                  placeholder="e.g. Dec 2027 / Ready to move"
                  value={possession}
                  onChange={(e) => setPossession(e.target.value)}
                />
              </label>
              <label className="field">
                Starting / Reference price (₹)
                <input
                  type="number"
                  min="0"
                  placeholder="Auto-computed from units if blank"
                  value={price}
                  onChange={(e) => {
                    const nextPrice = e.target.value;
                    setPrice(nextPrice);
                    const nextDefaults = buildStep1Defaults({ price: nextPrice });
                    syncUntouchedUnits(floors, nextDefaults);
                    syncTemplateFromDefaults(nextDefaults);
                  }}
                />
                {Number(price) > 0 && <small>{inr(Number(price))}</small>}
              </label>
              <label className="field">
                Built-up area (sq ft)
                <input
                  type="number"
                  min="0"
                  placeholder="e.g. 1200"
                  value={area}
                  onChange={(e) => {
                    const nextArea = e.target.value;
                    setArea(nextArea);
                    const nextDefaults = buildStep1Defaults({ area: nextArea });
                    syncUntouchedUnits(floors, nextDefaults);
                    syncTemplateFromDefaults(nextDefaults);
                  }}
                />
              </label>
              <label className="field">
                Carpet area (sq ft)
                <input
                  type="number"
                  min="0"
                  placeholder="e.g. 900"
                  value={carpetArea}
                  onChange={(e) => {
                    const nextCarpet = e.target.value;
                    setCarpetArea(nextCarpet);
                    const nextDefaults = buildStep1Defaults({
                      carpetArea: nextCarpet,
                    });
                    syncUntouchedUnits(floors, nextDefaults);
                    syncTemplateFromDefaults(nextDefaults);
                  }}
                />
              </label>
              {category === "Residential" && (
                <>
                  <label className="field">
                    Default bedrooms
                    <input
                      type="number"
                      min="0"
                      max="30"
                      value={beds}
                      onChange={(e) => {
                        const nextBeds = e.target.value;
                        setBeds(nextBeds);
                        const nextDefaults = buildStep1Defaults({
                          beds: nextBeds,
                        });
                        syncUntouchedUnits(floors, nextDefaults);
                        syncTemplateFromDefaults(nextDefaults);
                      }}
                    />
                  </label>
                  <label className="field">
                    Default bathrooms
                    <input
                      type="number"
                      min="0"
                      max="30"
                      value={baths}
                      onChange={(e) => setBaths(e.target.value)}
                    />
                  </label>
                </>
              )}
            </div>

            <div className="wizard-section-title">
              <span>Amenities</span>
              <small className="muted">{amenities.length} selected</small>
            </div>
            <div className="wizard-amenity-chips">
              {DEFAULT_AMENITY_OPTIONS.map((am) => (
                <button
                  key={am}
                  type="button"
                  className={`wizard-chip-btn ${amenities.includes(am) ? "selected" : ""}`}
                  onClick={() => toggleAmenity(am)}
                >
                  {amenities.includes(am) && <Check size={11} />}
                  {am}
                </button>
              ))}
              {amenities
                .filter(
                  (am) =>
                    !(DEFAULT_AMENITY_OPTIONS as readonly string[]).includes(
                      am,
                    ),
                )
                .map((am) => (
                  <button
                    key={am}
                    type="button"
                    className="wizard-chip-btn selected"
                    onClick={() => toggleAmenity(am)}
                  >
                    <Check size={11} />
                    {am} ×
                  </button>
                ))}
            </div>
            <div
              style={{
                display: "flex",
                gap: 8,
                marginTop: 8,
                maxWidth: 360,
              }}
            >
              <input
                className="field-input"
                style={{
                  flex: 1,
                  border: "1px solid #dbe2db",
                  borderRadius: 7,
                  padding: "6px 9px",
                  fontSize: 11.5,
                }}
                placeholder="Add custom amenity…"
                value={customAmenity}
                onChange={(e) => setCustomAmenity(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addCustomAmenity();
                  }
                }}
              />
              <button
                type="button"
                className="btn secondary mini-btn"
                onClick={addCustomAmenity}
              >
                <Plus size={12} />
                Add
              </button>
            </div>

            <div className="wizard-section-title">
              <span>Payment milestones</span>
              <small className="muted">
                Total: {milestonePctTotal}%{" "}
                <button
                  type="button"
                  className="text-action"
                  onClick={() => {
                    const nextMilestones = [
                      ...paymentMilestones,
                      { label: "", percentage: 0, dueStage: "" },
                    ];
                    setPaymentMilestones(nextMilestones);
                    syncUntouchedUnits(
                      floors,
                      buildStep1Defaults({ paymentMilestones: nextMilestones }),
                    );
                  }}
                >
                  + Add row
                </button>
              </small>
            </div>
            <div className="wizard-milestone-list">
              {paymentMilestones.map((m, idx) => (
                <div key={idx} className="wizard-milestone-row">
                  <input
                    placeholder="Milestone label"
                    value={m.label}
                    onChange={(e) => {
                      const nextMilestones = paymentMilestones.map((row, i) =>
                        i === idx ? { ...row, label: e.target.value } : row,
                      );
                      setPaymentMilestones(nextMilestones);
                      syncUntouchedUnits(
                        floors,
                        buildStep1Defaults({ paymentMilestones: nextMilestones }),
                      );
                    }}
                  />
                  <input
                    type="number"
                    min="0"
                    max="100"
                    placeholder="%"
                    value={m.percentage}
                    onChange={(e) => {
                      const nextMilestones = paymentMilestones.map((row, i) =>
                        i === idx
                          ? { ...row, percentage: Number(e.target.value) || 0 }
                          : row,
                      );
                      setPaymentMilestones(nextMilestones);
                      syncUntouchedUnits(
                        floors,
                        buildStep1Defaults({ paymentMilestones: nextMilestones }),
                      );
                    }}
                  />
                  <input
                    placeholder="Due stage"
                    value={m.dueStage}
                    onChange={(e) => {
                      const nextMilestones = paymentMilestones.map((row, i) =>
                        i === idx
                          ? { ...row, dueStage: e.target.value }
                          : row,
                      );
                      setPaymentMilestones(nextMilestones);
                      syncUntouchedUnits(
                        floors,
                        buildStep1Defaults({ paymentMilestones: nextMilestones }),
                      );
                    }}
                  />
                  <button
                    type="button"
                    className="icon-btn mini"
                    aria-label="Remove milestone"
                    onClick={() => {
                      const nextMilestones = paymentMilestones.filter(
                        (_, i) => i !== idx,
                      );
                      setPaymentMilestones(nextMilestones);
                      syncUntouchedUnits(
                        floors,
                        buildStep1Defaults({ paymentMilestones: nextMilestones }),
                      );
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>

            <label className="field" style={{ marginTop: 12 }}>
              Property description
              <textarea
                rows={2}
                maxLength={1500}
                placeholder="Project highlights, connectivity, approvals, specification summary…"
                value={description}
                onChange={(e) => {
                  const nextDesc = e.target.value;
                  setDescription(nextDesc);
                  syncUntouchedUnits(
                    floors,
                    buildStep1Defaults({ description: nextDesc }),
                  );
                }}
              />
            </label>

            <div className="field" style={{ marginTop: 12 }}>
              Cover photo preset
              <div className="photo-picker">
                {PROPERTY_PRESET_IMAGES.map((preset, idx) => (
                  <label key={preset}>
                    <input
                      type="radio"
                      name="wizard-cover"
                      value={preset}
                      checked={imagePreset === preset}
                      onChange={() => setImagePreset(preset)}
                    />
                    <img
                      src={`/images/${preset}.jpg`}
                      alt={`Cover option ${idx + 1}`}
                    />
                  </label>
                ))}
              </div>
            </div>
          </div>
        )}

        {step === 2 && (
          <div>
            <div className="form-tip" style={{ marginBottom: 14 }}>
              <Layers3 size={16} />
              <span>
                Enter the total number of floors (1–100). Floor rows generate
                immediately and preserve your edits if you adjust the count.
              </span>
            </div>

            <div
              className="form-grid"
              style={{ alignItems: "end", marginBottom: 14 }}
            >
              <label className="field">
                Total floor count (1–100) <em>*</em>
                <input
                  type="number"
                  min="1"
                  max="100"
                  value={totalFloorsInput}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setTotalFloorsInput(raw);
                    if (raw.trim() === "") return;
                    const parsed = Number(raw);
                    if (Number.isFinite(parsed) && parsed >= 1) {
                      handleTotalFloorsChange(parsed);
                    }
                  }}
                  onBlur={() => {
                    const trimmed = totalFloorsInput.trim();
                    const parsed = Number(trimmed);
                    if (trimmed === "" || !Number.isFinite(parsed) || parsed < 1) {
                      setTotalFloorsInput(String(totalFloors));
                    }
                  }}
                />
              </label>
              <label className="checkbox-label" style={{ paddingBottom: 8 }}>
                <input
                  type="checkbox"
                  checked={startFromGround}
                  onChange={(e) =>
                    handleTotalFloorsChange(totalFloors, e.target.checked)
                  }
                />
                <span>Include Ground Floor (G, 1, 2…)</span>
              </label>
            </div>

            <div className="wizard-floor-list">
              {floors.map((fl) => (
                <div key={fl.floorIndex} className="wizard-floor-card">
                  <div className="wizard-floor-head">
                    <span className="wizard-floor-badge">
                      <Building2 size={13} />
                      Floor row #{fl.floorIndex + 1}
                    </span>
                    <div className="wizard-floor-inputs">
                      <label>
                        Floor label
                        <input
                          style={{ width: 90 }}
                          maxLength={20}
                          value={fl.floor}
                          onChange={(e) =>
                            updateFloor(fl.floorIndex, {
                              floor: e.target.value,
                            })
                          }
                        />
                      </label>
                      <label>
                        Tower / Wing
                        <input
                          style={{ width: 110 }}
                          maxLength={40}
                          placeholder="e.g. A"
                          value={fl.tower}
                          onChange={(e) =>
                            updateFloor(fl.floorIndex, {
                              tower: e.target.value,
                            })
                          }
                        />
                      </label>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {step === 3 && (
          <div>
            <div className="wizard-toolbar">
              <label className="field" style={{ maxWidth: 210 }}>
                Quick-apply units per floor
                <input
                  type="number"
                  min="0"
                  max="50"
                  value={bulkFloorCount}
                  onChange={(e) => setBulkFloorCount(e.target.value)}
                />
              </label>
              <button
                type="button"
                className="btn secondary mini-btn"
                onClick={() =>
                  applyUnitCountToAllFloors(Number(bulkFloorCount))
                }
              >
                Apply to all {floors.length} floors
              </button>
              <div style={{ marginLeft: "auto", fontSize: 11.5, color: "#4d6e47" }}>
                <b>{floors.length}</b> floors · <b>{totalUnits}</b> units total
              </div>
            </div>

            <div className="wizard-floor-list">
              {floors.map((fl) => {
                const floorUnits = units.filter(
                  (u) => u.floorIndex === fl.floorIndex,
                );
                return (
                  <div key={fl.floorIndex} className="wizard-floor-card">
                    <div className="wizard-floor-head">
                      <span className="wizard-floor-badge">
                        Floor {fl.floor}
                        {fl.tower ? ` · Tower ${fl.tower}` : ""}
                      </span>
                      <div className="wizard-floor-inputs">
                        <label>
                          Units on floor
                          <input
                            type="number"
                            min="0"
                            max="50"
                            style={{ width: 85 }}
                            value={fl.unitCount}
                            onChange={(e) =>
                              updateFloor(fl.floorIndex, {
                                unitCount: Math.min(
                                  50,
                                  Math.max(
                                    0,
                                    Math.floor(Number(e.target.value) || 0),
                                  ),
                                ),
                              })
                            }
                          />
                        </label>
                        <small className="muted">
                          {floorUnits.length} unit
                          {floorUnits.length === 1 ? "" : "s"}
                        </small>
                      </div>
                    </div>
                    {floorUnits.length > 0 && (
                      <div className="wizard-unit-preview">
                        {floorUnits.map((u) => (
                          <span key={u.key} className="wizard-unit-chip">
                            {u.unitNo}
                            <small style={{ color: "#7d9276", fontWeight: 500 }}>
                              {u.config || u.type}
                            </small>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {step === 4 && (
          <div>
            <div className="wizard-toolbar">
              <label className="field">
                Config
                <input
                  value={template.config}
                  onChange={(e) => {
                    setTemplateTouched(true);
                    setTemplate({ ...template, config: e.target.value });
                  }}
                />
              </label>
              <label className="field">
                Carpet (sq ft)
                <input
                  type="number"
                  min="0"
                  value={template.carpetSqft}
                  onChange={(e) => {
                    setTemplateTouched(true);
                    setTemplate({ ...template, carpetSqft: e.target.value });
                  }}
                />
              </label>
              <label className="field">
                Built-up (sq ft)
                <input
                  type="number"
                  min="0"
                  value={template.superBuiltupArea}
                  onChange={(e) => {
                    setTemplateTouched(true);
                    setTemplate({
                      ...template,
                      superBuiltupArea: e.target.value,
                    });
                  }}
                />
              </label>
              <label className="field">
                Facing
                <select
                  value={template.facing}
                  onChange={(e) => {
                    setTemplateTouched(true);
                    setTemplate({ ...template, facing: e.target.value });
                  }}
                >
                  {UNIT_FACING_OPTIONS.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                Base price (₹)
                <input
                  type="number"
                  min="0"
                  value={template.basePrice}
                  onChange={(e) => {
                    setTemplateTouched(true);
                    setTemplate({ ...template, basePrice: e.target.value });
                  }}
                />
              </label>
              <label className="field">
                Floor rise (₹)
                <input
                  type="number"
                  min="0"
                  placeholder="Keep per-floor"
                  value={template.floorRise}
                  onChange={(e) => {
                    setTemplateTouched(true);
                    setTemplate({ ...template, floorRise: e.target.value });
                  }}
                />
              </label>
              <label className="field">
                Status
                <select
                  value={template.status}
                  onChange={(e) => {
                    setTemplateTouched(true);
                    setTemplate({
                      ...template,
                      status: e.target.value as UnitStatus,
                    });
                  }}
                >
                  {UNIT_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="btn secondary mini-btn"
                onClick={() => applyTemplateToScope()}
              >
                <Sparkles size={12} />
                Apply to all {totalUnits} units
              </button>
            </div>

            <div className="wizard-step4-floors">
              {floors.map((fl) => {
                const floorUnits = units.filter(
                  (u) => u.floorIndex === fl.floorIndex,
                );
                if (!floorUnits.length) return null;
                return (
                  <div key={fl.floorIndex} className="wizard-step4-floor">
                    <div className="wizard-step4-floor-head">
                      <span className="wizard-floor-badge">
                        Floor {fl.floor}
                        {fl.tower ? ` · Tower ${fl.tower}` : ""} ({floorUnits.length}{" "}
                        units)
                      </span>
                      <button
                        type="button"
                        className="text-action"
                        onClick={() => applyTemplateToScope(fl.floorIndex)}
                      >
                        Apply template to Floor {fl.floor}
                      </button>
                    </div>
                    <div className="wizard-step4-table-wrap">
                      <table className="wizard-step4-table">
                        <thead>
                          <tr>
                            <th>Unit No</th>
                            <th>Category &amp; Type</th>
                            <th>Config</th>
                            <th>Carpet / Built-up</th>
                            <th>Facing</th>
                            <th>Base / Rise / PLC / Other (₹)</th>
                            <th>List Price</th>
                            <th>Status</th>
                            <th />
                          </tr>
                        </thead>
                        <tbody>
                          {floorUnits.map((u) => {
                            const expanded =
                              !!expandedKeys[u.key] ||
                              u.status === "Booked" ||
                              u.status === "Sold" ||
                              u.status === "On hold";
                            return (
                              <Fragment key={u.key}>
                                <tr>
                                  <td>
                                    <input
                                      style={{ width: 78 }}
                                      value={u.unitNo}
                                      onChange={(e) =>
                                        updateUnit(u.key, {
                                          unitNo: e.target.value,
                                        })
                                      }
                                    />
                                  </td>
                                  <td>
                                    <div style={{ display: "flex", gap: 4 }}>
                                      <select
                                        style={{ width: 92 }}
                                        value={u.category}
                                        onChange={(e) => {
                                          const c = e.target.value;
                                          updateUnit(u.key, {
                                            category: c,
                                            type: (CATEGORY_TYPES[c] ?? [
                                              "Apartment",
                                            ])[0],
                                          });
                                        }}
                                      >
                                        {PROPERTY_CATEGORIES.map((c) => (
                                          <option key={c} value={c}>
                                            {c}
                                          </option>
                                        ))}
                                      </select>
                                      <select
                                        style={{ width: 96 }}
                                        value={u.type}
                                        onChange={(e) =>
                                          updateUnit(u.key, {
                                            type: e.target.value,
                                          })
                                        }
                                      >
                                        {(
                                          CATEGORY_TYPES[u.category] ?? [
                                            "Apartment",
                                          ]
                                        ).map((t) => (
                                          <option key={t} value={t}>
                                            {t}
                                          </option>
                                        ))}
                                      </select>
                                    </div>
                                  </td>
                                  <td>
                                    <input
                                      style={{ width: 72 }}
                                      value={u.config}
                                      onChange={(e) =>
                                        updateUnit(u.key, {
                                          config: e.target.value,
                                        })
                                      }
                                    />
                                  </td>
                                  <td>
                                    <div style={{ display: "flex", gap: 4 }}>
                                      <input
                                        type="number"
                                        min="0"
                                        style={{ width: 62 }}
                                        title="Carpet sq ft"
                                        value={u.carpetSqft}
                                        onChange={(e) =>
                                          updateUnit(u.key, {
                                            carpetSqft:
                                              Number(e.target.value) || 0,
                                          })
                                        }
                                      />
                                      <input
                                        type="number"
                                        min="0"
                                        style={{ width: 62 }}
                                        title="Super built-up sq ft"
                                        value={u.superBuiltupArea}
                                        onChange={(e) =>
                                          updateUnit(u.key, {
                                            superBuiltupArea:
                                              Number(e.target.value) || 0,
                                          })
                                        }
                                      />
                                    </div>
                                  </td>
                                  <td>
                                    <select
                                      style={{ width: 86 }}
                                      value={u.facing}
                                      onChange={(e) =>
                                        updateUnit(u.key, {
                                          facing: e.target.value,
                                        })
                                      }
                                    >
                                      {UNIT_FACING_OPTIONS.map((f) => (
                                        <option key={f} value={f}>
                                          {f}
                                        </option>
                                      ))}
                                    </select>
                                  </td>
                                  <td>
                                    <div style={{ display: "flex", gap: 4 }}>
                                      <input
                                        type="number"
                                        min="0"
                                        style={{ width: 78 }}
                                        title="Base price"
                                        value={u.basePrice}
                                        onChange={(e) =>
                                          updateUnit(u.key, {
                                            basePrice:
                                              Number(e.target.value) || 0,
                                          })
                                        }
                                      />
                                      <input
                                        type="number"
                                        min="0"
                                        style={{ width: 62 }}
                                        title="Floor rise"
                                        value={u.floorRise}
                                        onChange={(e) =>
                                          updateUnit(u.key, {
                                            floorRise:
                                              Number(e.target.value) || 0,
                                          })
                                        }
                                      />
                                      <input
                                        type="number"
                                        min="0"
                                        style={{ width: 58 }}
                                        title="PLC"
                                        value={u.plcAmount}
                                        onChange={(e) =>
                                          updateUnit(u.key, {
                                            plcAmount:
                                              Number(e.target.value) || 0,
                                          })
                                        }
                                      />
                                      <input
                                        type="number"
                                        min="0"
                                        style={{ width: 58 }}
                                        title="Other charges"
                                        value={u.otherCharges}
                                        onChange={(e) =>
                                          updateUnit(u.key, {
                                            otherCharges:
                                              Number(e.target.value) || 0,
                                          })
                                        }
                                      />
                                    </div>
                                  </td>
                                  <td>
                                    <b style={{ color: "#3d683b", whiteSpace: "nowrap" }}>
                                      {u.listPrice ? inr(u.listPrice) : "TBD"}
                                    </b>
                                  </td>
                                  <td>
                                    <select
                                      style={{ width: 92 }}
                                      value={u.status}
                                      onChange={(e) =>
                                        updateUnit(u.key, {
                                          status: e.target.value as UnitStatus,
                                        })
                                      }
                                    >
                                      {UNIT_STATUSES.map((st) => (
                                        <option key={st} value={st}>
                                          {st}
                                        </option>
                                      ))}
                                    </select>
                                  </td>
                                  <td>
                                    <button
                                      type="button"
                                      className="icon-btn mini"
                                      aria-label={`Toggle details for ${u.unitNo}`}
                                      onClick={() =>
                                        setExpandedKeys((prev) => ({
                                          ...prev,
                                          [u.key]: !prev[u.key],
                                        }))
                                      }
                                    >
                                      {expanded ? (
                                        <ChevronUp size={13} />
                                      ) : (
                                        <ChevronDown size={13} />
                                      )}
                                    </button>
                                  </td>
                                </tr>
                                {expanded && (
                                  <tr key={`${u.key}-detail`}>
                                    <td colSpan={9} className="wizard-unit-expand">
                                      <div className="form-grid">
                                        <label className="field">
                                          Unit description / highlights
                                          <input
                                            maxLength={1000}
                                            placeholder="Corner balcony, garden view, Vastu compliant…"
                                            value={u.description}
                                            onChange={(e) =>
                                              updateUnit(u.key, {
                                                description: e.target.value,
                                              })
                                            }
                                          />
                                        </label>
                                        <label className="field">
                                          Sales notes
                                          <input
                                            maxLength={500}
                                            placeholder="Internal advisor notes…"
                                            value={u.notes}
                                            onChange={(e) =>
                                              updateUnit(u.key, {
                                                notes: e.target.value,
                                              })
                                            }
                                          />
                                        </label>
                                      </div>
                                      {(u.status === "On hold" ||
                                        u.status === "Booked" ||
                                        u.status === "Sold") && (
                                        <div
                                          className="form-grid"
                                          style={{ marginTop: 8 }}
                                        >
                                          <label className="field">
                                            Buyer client{" "}
                                            {u.status !== "On hold" && (
                                              <small>(client or lead required)</small>
                                            )}
                                            <select
                                              value={u.clientId ?? ""}
                                              onChange={(e) =>
                                                updateUnit(u.key, {
                                                  clientId: e.target.value
                                                    ? Number(e.target.value)
                                                    : null,
                                                })
                                              }
                                            >
                                              <option value="">
                                                Select buyer client…
                                              </option>
                                              {data.clients.map((c) => (
                                                <option key={c.id} value={c.id}>
                                                  {c.name}
                                                  {c.phone ? ` · ${c.phone}` : ""}
                                                </option>
                                              ))}
                                            </select>
                                          </label>
                                          <label className="field">
                                            Or buyer lead
                                            <select
                                              value={u.buyerLeadId ?? ""}
                                              onChange={(e) =>
                                                updateUnit(u.key, {
                                                  buyerLeadId: e.target.value
                                                    ? Number(e.target.value)
                                                    : null,
                                                })
                                              }
                                            >
                                              <option value="">
                                                Select buyer lead…
                                              </option>
                                              {openLeads.map((l) => (
                                                <option key={l.id} value={l.id}>
                                                  {l.name} · {l.stage}
                                                </option>
                                              ))}
                                            </select>
                                          </label>
                                          <label className="field">
                                            Agreement value (₹)
                                            <input
                                              type="number"
                                              min="0"
                                              value={u.agreementValue || u.listPrice}
                                              onChange={(e) =>
                                                updateUnit(u.key, {
                                                  agreementValue:
                                                    Number(e.target.value) || 0,
                                                })
                                              }
                                            />
                                          </label>
                                          {u.status === "On hold" && (
                                            <label className="field">
                                              Hold expiry date
                                              <input
                                                type="date"
                                                value={u.holdExpiresAt}
                                                onChange={(e) =>
                                                  updateUnit(u.key, {
                                                    holdExpiresAt: e.target.value,
                                                  })
                                                }
                                              />
                                            </label>
                                          )}
                                        </div>
                                      )}
                                    </td>
                                  </tr>
                                )}
                              </Fragment>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
      </div>

      <div className="modal-footer">
        <span className="status-pill enabled">
          Step {step} of 4 · {totalUnits} unit{totalUnits === 1 ? "" : "s"}
        </span>
        {step > 1 && (
          <button
            type="button"
            className="btn secondary"
            disabled={busy}
            onClick={() => {
              setError("");
              setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3 | 4) : s));
            }}
          >
            <ArrowLeft size={14} />
            Back
          </button>
        )}
        <button type="button" className="btn secondary" onClick={onClose}>
          Cancel
        </button>
        {step < 4 ? (
          <button type="button" className="btn primary" onClick={goNext}>
            Next
            <ArrowRight size={14} />
          </button>
        ) : (
          <button
            type="button"
            className="btn primary"
            disabled={busy || totalUnits === 0}
            onClick={() => void handleSubmit()}
          >
            {busy ? (
              <LoaderCircle className="spin" size={14} />
            ) : (
              <Check size={14} />
            )}
            Save Property &amp; {totalUnits} Unit{totalUnits === 1 ? "" : "s"}
          </button>
        )}
      </div>
    </Modal>
  );
}
