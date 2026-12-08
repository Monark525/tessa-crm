'use client';
import Link from 'next/link';

import React, { useState, useEffect, useMemo } from 'react';
import Papa from 'papaparse';
import { useRouter } from 'next/navigation';
import { supabase } from '../../../lib/supabase';
import { sanitizeText, formatPhoneNumber, formatDateDisplay } from '../../../lib/sanitizer';
import {
  Upload, FileSpreadsheet, CheckCircle, ArrowRight, Database, RefreshCw,
  Eye, ArrowLeft, Plus, AlertTriangle, ChevronDown, Check, LogOut,
  ShieldCheck, Sparkles, Users
} from 'lucide-react';

const CORE_FIELDS = [
  // General & Auction
  { key: 'deal_type', label: 'Deal Type', isMulti: false },
  { key: 'county', label: '[Auction] County', isMulti: false },
  { key: 'case_number', label: '[Auction] Case Number', isMulti: false },
  { key: 'parcel_id', label: '[Auction] Parcel ID', isMulti: false },
  { key: 'opening_bid', label: '[Auction] Opening Bid', isMulti: false },
  { key: 'amount_sold', label: '[Auction] Amount Sold', isMulti: false },
  { key: 'excess_funds', label: '[Auction] Excess Funds', isMulti: false },
  { key: 'auction_date', label: '[Auction] Auction Date', isMulti: false },

  // Property Info
  { key: 'prop_address', label: '[Property] Address', isMulti: false },
  { key: 'prop_city', label: '[Property] City', isMulti: false },
  { key: 'prop_state', label: '[Property] State', isMulti: false },
  { key: 'prop_zip', label: '[Property] Zip', isMulti: false },

  // Owner 1
  { key: 'o1_fname', label: '[Owner 1] First Name', isMulti: false },
  { key: 'o1_mname', label: '[Owner 1] Middle Name', isMulti: false },
  { key: 'o1_lname', label: '[Owner 1] Last Name', isMulti: false },
  { key: 'o1_mail_address', label: '[Owner 1] Mailing Address', isMulti: false },
  { key: 'o1_mail_city', label: '[Owner 1] Mailing City', isMulti: false },
  { key: 'o1_mail_state', label: '[Owner 1] Mailing State', isMulti: false },
  { key: 'o1_mail_zip', label: '[Owner 1] Mailing Zip', isMulti: false },
  { key: 'o1_phones', label: '[Owner 1] Phones (Select Multiple)', isMulti: true },
  { key: 'o1_emails', label: '[Owner 1] Emails (Select Multiple)', isMulti: true },

  // Owner 2
  { key: 'o2_fname', label: '[Owner 2] First Name', isMulti: false },
  { key: 'o2_lname', label: '[Owner 2] Last Name', isMulti: false },
  { key: 'o2_mail_address', label: '[Owner 2] Mailing Address', isMulti: false },
  { key: 'o2_mail_city', label: '[Owner 2] Mailing City', isMulti: false },
  { key: 'o2_mail_state', label: '[Owner 2] Mailing State', isMulti: false },
  { key: 'o2_mail_zip', label: '[Owner 2] Mailing Zip', isMulti: false },
  { key: 'o2_phones', label: '[Owner 2] Phones (Select Multiple)', isMulti: true },
  { key: 'o2_emails', label: '[Owner 2] Emails (Select Multiple)', isMulti: true },
];

type ContactSubField =
  | 'fname'
  | 'mname'
  | 'lname'
  | 'fullname'
  | 'phone'
  | 'email'
  | 'mail_address'
  | 'mail_city'
  | 'mail_state'
  | 'mail_zip'
  | 'ignored_meta';

interface DetectedContactColumn {
  header: string;
  role: 'relative' | 'associate';
  index: number;
  subField: ContactSubField;
  order: number;
  targetDisplay: string;
}

function normalizeHeader(header: string): string {
  return header
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Intelligently classifies any CSV header belonging to a Relative (1..N) or Associate (1..N)
 */
function classifyContactHeader(header: string): DetectedContactColumn | null {
  const norm = normalizeHeader(header);

  let role: 'relative' | 'associate' | null = null;
  let index = 1;
  let remainder = '';

  const relNumbered = norm.match(/^(?:custom\s+)?(?:relative|rel|r)\s*(\d+)(?:\s+(.*))?$/i);
  const relOrdinal = !relNumbered
    ? norm.match(/^(?:custom\s+)?(\d+)(?:st|nd|rd|th)\s+(?:relative|rel)(?:\s+(.*))?$/i)
    : null;
  const relUnnumbered = !relNumbered && !relOrdinal
    ? norm.match(/^(?:custom\s+)?(?:relative|rel)\s+([a-z].*)$/i)
    : null;

  const assocNumbered = !relNumbered && !relOrdinal && !relUnnumbered
    ? norm.match(/^(?:custom\s+)?(?:associate|assoc|a)\s*(\d+)(?:\s+(.*))?$/i)
    : null;
  const assocOrdinal = !relNumbered && !relOrdinal && !relUnnumbered && !assocNumbered
    ? norm.match(/^(?:custom\s+)?(\d+)(?:st|nd|rd|th)\s+(?:associate|assoc)(?:\s+(.*))?$/i)
    : null;
  const assocUnnumbered = !relNumbered && !relOrdinal && !relUnnumbered && !assocNumbered && !assocOrdinal
    ? norm.match(/^(?:custom\s+)?(?:associate|assoc)\s+([a-z].*)$/i)
    : null;

  if (relNumbered) {
    role = 'relative';
    index = parseInt(relNumbered[1], 10);
    remainder = (relNumbered[2] || '').trim();
  } else if (relOrdinal) {
    role = 'relative';
    index = parseInt(relOrdinal[1], 10);
    remainder = (relOrdinal[2] || '').trim();
  } else if (relUnnumbered) {
    role = 'relative';
    index = 1;
    remainder = (relUnnumbered[1] || '').trim();
  } else if (assocNumbered) {
    role = 'associate';
    index = parseInt(assocNumbered[1], 10);
    remainder = (assocNumbered[2] || '').trim();
  } else if (assocOrdinal) {
    role = 'associate';
    index = parseInt(assocOrdinal[1], 10);
    remainder = (assocOrdinal[2] || '').trim();
  } else if (assocUnnumbered) {
    role = 'associate';
    index = 1;
    remainder = (assocUnnumbered[1] || '').trim();
  }

  if (!role || Number.isNaN(index) || index < 1) return null;

  const isNativeRel = role === 'relative' && index <= 5;
  const targetPrefix = isNativeRel
    ? `r${index}`
    : role === 'relative'
    ? `custom_relative_${index}`
    : `custom_associate_${index}`;

  let subField: ContactSubField = 'ignored_meta';
  let order = 999;

  if (remainder === '' || /^(?:full\s*name|name)$/i.test(remainder)) {
    subField = 'fullname';
  } else if (/^(?:first\s*name|first|fname|f\s*name)$/i.test(remainder)) {
    subField = 'fname';
  } else if (/^(?:middle\s*name|middle|mname|m\s*name)$/i.test(remainder)) {
    subField = 'mname';
  } else if (/^(?:last\s*name|last|lname|l\s*name|surname)$/i.test(remainder)) {
    subField = 'lname';
  } else if (
    /\b(?:phone|phones|mobile|mobiles|cell|cells|tel|telephone)\b/i.test(remainder) &&
    !/\b(?:type|status|carrier|line|score|dnc|valid|verified|source|date|timezone)\b/i.test(remainder)
  ) {
    subField = 'phone';
    const orderMatch = remainder.match(/(\d+)/);
    order = orderMatch ? parseInt(orderMatch[1], 10) : 50;
  } else if (
    /\b(?:email|emails|e\s*mail|e\s*mails)\b/i.test(remainder) &&
    !/\b(?:type|status|score|valid|verified|source|date)\b/i.test(remainder)
  ) {
    subField = 'email';
    const orderMatch = remainder.match(/(\d+)/);
    order = orderMatch ? parseInt(orderMatch[1], 10) : 50;
  } else if (
    /\b(?:mail(?:ing)?\s*address|street\s*address|street|address|addr)\b/i.test(remainder) &&
    !/\b(?:city|state|zip|postal|email)\b/i.test(remainder)
  ) {
    subField = 'mail_address';
  } else if (/\b(?:mail(?:ing)?\s*city|city)\b/i.test(remainder)) {
    subField = 'mail_city';
  } else if (/\b(?:mail(?:ing)?\s*state|state|st)\b/i.test(remainder)) {
    subField = 'mail_state';
  } else if (/\b(?:mail(?:ing)?\s*zip|zip(?:\s*code)?|postal(?:\s*code)?)\b/i.test(remainder)) {
    subField = 'mail_zip';
  }

  const targetDisplay =
    subField === 'ignored_meta'
      ? 'Skipped (metadata)'
      : subField === 'phone'
      ? `${targetPrefix}_phones`
      : subField === 'email'
      ? `${targetPrefix}_emails`
      : subField === 'fullname'
      ? `${targetPrefix}_fname + _lname`
      : subField === 'mname'
      ? `${targetPrefix}_fname (middle)`
      : `${targetPrefix}_${subField}`;

  return {
    header,
    role,
    index,
    subField,
    order,
    targetDisplay,
  };
}

/**
 * Smart pre-mapper for standard Core Fields (Deal Type, County, Property, Owner 1/2)
 */
function autoDetectCoreMappings(headers: string[]): Record<string, string[]> {
  const map: Record<string, string[]> = {};
  const add = (key: string, header: string) => {
    if (!map[key]) map[key] = [];
    if (!map[key].includes(header)) map[key].push(header);
  };

  headers.forEach((header) => {
    if (classifyContactHeader(header)) return;

    const norm = normalizeHeader(header);

    // General & Auction
    if (/^(?:deal\s*type|surplus\s*type)$/i.test(norm)) return add('deal_type', header);
    if (/^(?:county|county\s*name)$/i.test(norm)) return add('county', header);
    if (/^(?:case\s*(?:number|no|num|id)?|docket(?:\s*number)?)$/i.test(norm)) return add('case_number', header);
    if (/^(?:parcel(?:\s*(?:id|number|no))?|apn|folio(?:\s*number)?)$/i.test(norm)) return add('parcel_id', header);
    if (/^(?:opening\s*bid|minimum\s*bid|min\s*bid|judgment\s*amount)$/i.test(norm)) return add('opening_bid', header);
    if (/^(?:amount\s*sold|sale\s*price|sold\s*amount|winning\s*bid|bid\s*amount)$/i.test(norm)) return add('amount_sold', header);
    if (/^(?:excess\s*funds|surplus(?:\s*(?:funds|amount|balance))?|overage(?:\s*amount)?)$/i.test(norm)) return add('excess_funds', header);
    if (/^(?:auction\s*date|sale\s*date|foreclosure\s*date|tax\s*deed\s*date)$/i.test(norm)) return add('auction_date', header);

    // Property
    if (/^(?:prop(?:erty)?\s*address|situs\s*address|property\s*street|address)$/i.test(norm)) return add('prop_address', header);
    if (/^(?:prop(?:erty)?\s*city|situs\s*city|city)$/i.test(norm)) return add('prop_city', header);
    if (/^(?:prop(?:erty)?\s*state|situs\s*state|state)$/i.test(norm)) return add('prop_state', header);
    if (/^(?:prop(?:erty)?\s*zip(?:\s*code)?|situs\s*zip|zip(?:\s*code)?)$/i.test(norm)) return add('prop_zip', header);

    // Owner 1
    if (/^(?:owner\s*1\s*|o1\s*|owner\s*)?(?:first\s*name|fname)$/i.test(norm)) return add('o1_fname', header);
    if (/^(?:owner\s*1\s*|o1\s*|owner\s*)?(?:middle\s*name|mname)$/i.test(norm)) return add('o1_mname', header);
    if (/^(?:owner\s*1\s*|o1\s*|owner\s*)?(?:last\s*name|lname)$/i.test(norm)) return add('o1_lname', header);
    if (/^(?:owner\s*1\s*|o1\s*|owner\s*)?mail(?:ing)?\s*address$/i.test(norm)) return add('o1_mail_address', header);
    if (/^(?:owner\s*1\s*|o1\s*|owner\s*)?mail(?:ing)?\s*city$/i.test(norm)) return add('o1_mail_city', header);
    if (/^(?:owner\s*1\s*|o1\s*|owner\s*)?mail(?:ing)?\s*state$/i.test(norm)) return add('o1_mail_state', header);
    if (/^(?:owner\s*1\s*|o1\s*|owner\s*)?mail(?:ing)?\s*zip(?:\s*code)?$/i.test(norm)) return add('o1_mail_zip', header);
    if (
      /^(?:owner\s*1\s*|o1\s*|owner\s*)?(?:phone|mobile|cell)(?:\s*\d+)?$/i.test(norm) &&
      !/\b(?:type|status|carrier|line|score|dnc)\b/i.test(norm)
    ) {
      return add('o1_phones', header);
    }
    if (
      /^(?:owner\s*1\s*|o1\s*|owner\s*)?e?\s*mail(?:\s*\d+)?$/i.test(norm) &&
      !/\b(?:type|status|score)\b/i.test(norm)
    ) {
      return add('o1_emails', header);
    }

    // Owner 2
    if (/^(?:owner\s*2\s*|o2\s*)(?:first\s*name|fname)$/i.test(norm)) return add('o2_fname', header);
    if (/^(?:owner\s*2\s*|o2\s*)(?:last\s*name|lname)$/i.test(norm)) return add('o2_lname', header);
    if (/^(?:owner\s*2\s*|o2\s*)mail(?:ing)?\s*address$/i.test(norm)) return add('o2_mail_address', header);
    if (/^(?:owner\s*2\s*|o2\s*)mail(?:ing)?\s*city$/i.test(norm)) return add('o2_mail_city', header);
    if (/^(?:owner\s*2\s*|o2\s*)mail(?:ing)?\s*state$/i.test(norm)) return add('o2_mail_state', header);
    if (/^(?:owner\s*2\s*|o2\s*)mail(?:ing)?\s*zip(?:\s*code)?$/i.test(norm)) return add('o2_mail_zip', header);
    if (
      /^(?:owner\s*2\s*|o2\s*)(?:phone|mobile|cell)(?:\s*\d+)?$/i.test(norm) &&
      !/\b(?:type|status|carrier|line|score|dnc)\b/i.test(norm)
    ) {
      return add('o2_phones', header);
    }
    if (
      /^(?:owner\s*2\s*|o2\s*)e?\s*mail(?:\s*\d+)?$/i.test(norm) &&
      !/\b(?:type|status|score)\b/i.test(norm)
    ) {
      return add('o2_emails', header);
    }
  });

  return map;
}

const MultiSelectDropdown = ({
  options,
  selectedValues,
  onChange,
}: {
  options: string[];
  selectedValues: string[];
  onChange: (vals: string[]) => void;
}) => {
  const [isOpen, setIsOpen] = useState(false);

  const toggleOption = (val: string) => {
    if (selectedValues.includes(val)) {
      onChange(selectedValues.filter((v) => v !== val));
    } else {
      onChange([...selectedValues, val]);
    }
  };

  return (
    <div className="relative">
      <div
        onClick={() => setIsOpen(!isOpen)}
        className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-slate-200 cursor-pointer flex justify-between items-center hover:border-indigo-500 transition-colors"
      >
        <span className="truncate text-slate-300">
          {selectedValues.length === 0
            ? '-- Select Columns --'
            : selectedValues.length === 1
            ? selectedValues[0]
            : `${selectedValues.length} columns selected`}
        </span>
        <ChevronDown
          className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </div>

      {isOpen && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setIsOpen(false)}></div>
          <div className="absolute z-50 mt-2 w-full bg-slate-800 border border-slate-600 rounded-xl shadow-2xl max-h-60 overflow-y-auto custom-scrollbar py-2">
            {options.length === 0 ? (
              <div className="px-4 py-2 text-sm text-slate-400">No columns found</div>
            ) : (
              options.map((opt) => (
                <div
                  key={opt}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleOption(opt);
                  }}
                  className="flex items-center gap-3 px-4 py-2.5 hover:bg-slate-700 cursor-pointer transition-colors group"
                >
                  <div
                    className={`w-4 h-4 rounded border flex items-center justify-center transition-colors ${
                      selectedValues.includes(opt)
                        ? 'bg-indigo-500 border-indigo-500'
                        : 'border-slate-500 bg-slate-900 group-hover:border-indigo-400'
                    }`}
                  >
                    {selectedValues.includes(opt) && (
                      <Check className="w-3 h-3 text-white" strokeWidth={3} />
                    )}
                  </div>
                  <span className="text-sm text-slate-200 truncate select-none">{opt}</span>
                </div>
              ))
            )}
          </div>
        </>
      )}
    </div>
  );
};

export default function CSVImporter() {
  const router = useRouter();

  // Auth & Profile State
  const [profile, setProfile] = useState<any>(null);
  const [companyName, setCompanyName] = useState<string>('');
  const [authLoading, setAuthLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  // Importer State
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [file, setFile] = useState<File | null>(null);
  const [csvHeaders, setCsvHeaders] = useState<string[]>([]);
  const [parsedData, setParsedData] = useState<Record<string, string>[]>([]);
  const [fieldMapping, setFieldMapping] = useState<Record<string, string[]>>({});
  const [customFields, setCustomFields] = useState<
    { key: string; label: string; isMulti: boolean }[]
  >([]);
  const [previewData, setPreviewData] = useState<Record<string, any>[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [showWarningModal, setShowWarningModal] = useState(false);
  const [unmappedHeadersList, setUnmappedHeadersList] = useState<string[]>([]);
  const [showAutoDetectedDetails, setShowAutoDetectedDetails] = useState(false);

  const combinedFields = [...CORE_FIELDS, ...customFields];

  // Auto-classified Relative (1..N) and Associate (1..N) columns
  const detectedContactColumns = useMemo(() => {
    const manuallyMapped = new Set(Object.values(fieldMapping).flat());
    const list: DetectedContactColumn[] = [];

    csvHeaders.forEach((header) => {
      if (manuallyMapped.has(header)) return;
      const classified = classifyContactHeader(header);
      if (classified) list.push(classified);
    });

    return list;
  }, [csvHeaders, fieldMapping]);

  const detectionStats = useMemo(() => {
    const relIndices = new Set<number>();
    const assocIndices = new Set<number>();
    let phoneCols = 0;
    let emailCols = 0;

    detectedContactColumns.forEach((col) => {
      if (col.subField === 'ignored_meta') return;
      if (col.role === 'relative') relIndices.add(col.index);
      if (col.role === 'associate') assocIndices.add(col.index);
      if (col.subField === 'phone') phoneCols++;
      if (col.subField === 'email') emailCols++;
    });

    return {
      relativesCount: relIndices.size,
      associatesCount: assocIndices.size,
      phoneCols,
      emailCols,
      activeColsCount: detectedContactColumns.filter((c) => c.subField !== 'ignored_meta').length,
    };
  }, [detectedContactColumns]);

  // Auth Hook
  useEffect(() => {
    const authenticateAndFetchProfile = async () => {
      try {
        const {
          data: { session },
          error: authError,
        } = await supabase.auth.getSession();
        if (authError || !session) return router.push('/login');

        const { data: profileData, error: profileError } = await supabase
          .from('profiles')
          .select(`id, full_name, role, company_id, companies (company_name)`)
          .eq('id', session.user.id)
          .single();

        if (profileError) throw profileError;

        setProfile(profileData);
        if (profileData.companies) {
          // @ts-ignore
          setCompanyName(profileData.companies.company_name || 'Unknown Company');
        }
      } catch (error: any) {
        setErrorMsg('Failed to verify workspace credentials.');
      } finally {
        setAuthLoading(false);
      }
    };
    authenticateAndFetchProfile();
  }, [router]);

  const processFile = (selectedFile: File) => {
    setFile(selectedFile);
    setErrorMsg('');
    Papa.parse<Record<string, string>>(selectedFile, {
      header: true,
      skipEmptyLines: 'greedy',
      complete: (results) => {
        if (results.meta.fields) {
          const headers = results.meta.fields;
          setCsvHeaders(headers);

          const strictValidData = results.data.filter((row) => {
            const hasRealData = Object.values(row).some((val) => {
              if (val === undefined || val === null) return false;
              const cleaned = String(val).trim();
              return cleaned !== '' && cleaned !== ',' && cleaned !== '-';
            });
            return hasRealData;
          });

          setParsedData(strictValidData);
          setCustomFields([]);
          setFieldMapping(autoDetectCoreMappings(headers));
          setShowAutoDetectedDetails(false);
          setStep(2);
        }
      },
    });
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files?.[0]) {
      if (
        e.dataTransfer.files[0].type === 'text/csv' ||
        e.dataTransfer.files[0].name.endsWith('.csv')
      ) {
        processFile(e.dataTransfer.files[0]);
      } else {
        alert('Please drop a valid .csv file.');
      }
    }
  };

  const handleMappingChange = (targetKey: string, values: string[]) => {
    setFieldMapping((prev) => ({ ...prev, [targetKey]: values }));
  };

  const addCustomField = () => {
    const fieldName = prompt('Enter the name for your custom field:');
    if (!fieldName) return;
    const key = `custom_${fieldName.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
    setCustomFields((prev) => [
      ...prev,
      { key, label: `[Custom] ${fieldName}`, isMulti: false },
    ]);
  };

  const validateMappingsAndProceed = () => {
    const allMappedColumns = new Set(Object.values(fieldMapping).flat());
    const autoHandledColumns = new Set(detectedContactColumns.map((c) => c.header));

    const unmapped = csvHeaders.filter(
      (header) => !allMappedColumns.has(header) && !autoHandledColumns.has(header)
    );

    if (unmapped.length > 0) {
      setUnmappedHeadersList(unmapped);
      setShowWarningModal(true);
    } else {
      processPreviewData(combinedFields, fieldMapping);
    }
  };

  const autoCreateCustomFieldsForUnmapped = () => {
    const newFields = unmappedHeadersList.map((header) => ({
      key: `custom_${header.toLowerCase().replace(/[^a-z0-9]/g, '_')}`,
      label: `[Custom] ${header}`,
      isMulti: false,
    }));

    const newMappings: Record<string, string[]> = {};
    newFields.forEach((field) => {
      newMappings[field.key] = [field.label.replace('[Custom] ', '')];
    });

    const updatedCustomFields = [...customFields, ...newFields];
    const updatedMappings = { ...fieldMapping, ...newMappings };
    const updatedCombinedFields = [...CORE_FIELDS, ...updatedCustomFields];

    setCustomFields(updatedCustomFields);
    setFieldMapping(updatedMappings);

    processPreviewData(updatedCombinedFields, updatedMappings);
  };

  const processPreviewData = (
    fieldsToUse: typeof combinedFields,
    mappingsToUse: typeof fieldMapping
  ) => {
    setShowWarningModal(false);

    const manuallyMappedSet = new Set(Object.values(mappingsToUse).flat());
    const activeContactCols = csvHeaders
      .filter((h) => !manuallyMappedSet.has(h))
      .map((h) => classifyContactHeader(h))
      .filter(
        (c): c is DetectedContactColumn => c !== null && c.subField !== 'ignored_meta'
      );

    const sanitizedRows = parsedData.map((row) => {
      const cleanRow: Record<string, any> = {};

      // 1. Process Core + Custom Mapped Fields
      fieldsToUse.forEach((field) => {
        const mappedColumns = mappingsToUse[field.key] || [];
        if (mappedColumns.length === 0) return;

        const rawValues = mappedColumns
          .map((col) => row[col])
          .filter(
            (val) =>
              val !== undefined && val !== null && String(val).trim() !== ''
          );

        if (rawValues.length === 0) return;

        if (field.key.includes('phone')) {
          const phones: string[] = [];
          rawValues.forEach((v) => {
            String(v)
              .split(',')
              .forEach((part) => {
                const formatted = formatPhoneNumber(part.trim());
                if (formatted && !phones.includes(formatted)) {
                  phones.push(formatted);
                }
              });
          });
          if (phones.length > 0) cleanRow[field.key] = phones.join(', ');
        } else if (field.key.includes('email')) {
          const emails: string[] = [];
          rawValues.forEach((v) => {
            String(v)
              .split(',')
              .forEach((part) => {
                const cleaned = part.trim().toLowerCase();
                if (cleaned && cleaned.includes('@') && !emails.includes(cleaned)) {
                  emails.push(cleaned);
                }
              });
          });
          if (emails.length > 0) cleanRow[field.key] = emails.join(', ');
        } else if (field.key.includes('date')) {
          cleanRow[field.key] = formatDateDisplay(String(rawValues[0]));
        } else if (
          field.key.includes('amount') ||
          field.key.includes('bid') ||
          field.key.includes('funds')
        ) {
          cleanRow[field.key] =
            parseFloat(String(rawValues[0]).replace(/[^0-9.-]+/g, '')) || 0;
        } else {
          cleanRow[field.key] = rawValues
            .map((v) => sanitizeText(String(v)))
            .join(' ');
        }
      });

      // 2. Intelligently Assemble ALL Relatives (1..N) & Associates (1..N)
      type PersonAccumulator = {
        role: 'relative' | 'associate';
        index: number;
        fname: string;
        mname: string;
        lname: string;
        fullname: string;
        phones: { order: number; value: string }[];
        emails: { order: number; value: string }[];
        mail_address: string;
        mail_city: string;
        mail_state: string;
        mail_zip: string;
      };

      const peopleMap = new Map<string, PersonAccumulator>();

      const getPerson = (
        role: 'relative' | 'associate',
        index: number
      ): PersonAccumulator => {
        const key = `${role}_${index}`;
        if (!peopleMap.has(key)) {
          peopleMap.set(key, {
            role,
            index,
            fname: '',
            mname: '',
            lname: '',
            fullname: '',
            phones: [],
            emails: [],
            mail_address: '',
            mail_city: '',
            mail_state: '',
            mail_zip: '',
          });
        }
        return peopleMap.get(key)!;
      };

      activeContactCols.forEach((col) => {
        const raw = row[col.header];
        if (raw === undefined || raw === null) return;
        const val = String(raw).trim();
        if (!val || val === '-' || val === ',') return;

        const person = getPerson(col.role, col.index);

        switch (col.subField) {
          case 'fname':
            person.fname = sanitizeText(val);
            break;
          case 'mname':
            person.mname = sanitizeText(val);
            break;
          case 'lname':
            person.lname = sanitizeText(val);
            break;
          case 'fullname':
            person.fullname = sanitizeText(val);
            break;
          case 'phone': {
            val.split(',').forEach((part) => {
              const trimmed = part.trim();
              const digits = trimmed.replace(/\D/g, '');
              if (
                digits.length >= 7 &&
                digits.length <= 15 &&
                !/[a-zA-Z]/.test(trimmed)
              ) {
                person.phones.push({
                  order: col.order,
                  value: formatPhoneNumber(trimmed),
                });
              }
            });
            break;
          }
          case 'email': {
            val.split(',').forEach((part) => {
              const cleaned = part.trim().toLowerCase();
              if (cleaned.includes('@') && /\S+@\S+\.\S+/.test(cleaned)) {
                person.emails.push({ order: col.order, value: cleaned });
              }
            });
            break;
          }
          case 'mail_address':
            person.mail_address = sanitizeText(val);
            break;
          case 'mail_city':
            person.mail_city = sanitizeText(val);
            break;
          case 'mail_state':
            person.mail_state = sanitizeText(val);
            break;
          case 'mail_zip':
            person.mail_zip = sanitizeText(val);
            break;
        }
      });

      const previewSummaryParts: string[] = [];

      Array.from(peopleMap.values())
        .sort((a, b) => {
          if (a.role !== b.role) return a.role === 'relative' ? -1 : 1;
          return a.index - b.index;
        })
        .forEach((person) => {
          let fname = person.fname;
          if (person.mname) {
            fname = [fname, person.mname].filter(Boolean).join(' ');
          }
          let lname = person.lname;

          if (!fname && !lname && person.fullname) {
            const parts = person.fullname.split(/\s+/);
            fname = parts[0] || '';
            lname = parts.slice(1).join(' ');
          }

          const uniquePhones: string[] = [];
          person.phones
            .sort((a, b) => a.order - b.order)
            .forEach((p) => {
              if (p.value && !uniquePhones.includes(p.value)) {
                uniquePhones.push(p.value);
              }
            });

          const uniqueEmails: string[] = [];
          person.emails
            .sort((a, b) => a.order - b.order)
            .forEach((e) => {
              if (e.value && !uniqueEmails.includes(e.value)) {
                uniqueEmails.push(e.value);
              }
            });

          const hasAnyData =
            Boolean(fname) ||
            Boolean(lname) ||
            Boolean(person.fullname) ||
            uniquePhones.length > 0 ||
            uniqueEmails.length > 0 ||
            Boolean(person.mail_address);

          if (!hasAnyData) return;

          const isNativeRel = person.role === 'relative' && person.index <= 5;
          const prefix = isNativeRel
            ? `r${person.index}`
            : person.role === 'relative'
            ? `custom_relative_${person.index}`
            : `custom_associate_${person.index}`;

          if (fname) cleanRow[`${prefix}_fname`] = fname;
          if (lname) cleanRow[`${prefix}_lname`] = lname;
          if (!isNativeRel && person.fullname && !fname && !lname) {
            cleanRow[`${prefix}_name`] = person.fullname;
          }
          if (uniquePhones.length > 0) {
            cleanRow[`${prefix}_phones`] = uniquePhones.join(', ');
          }
          if (uniqueEmails.length > 0) {
            cleanRow[`${prefix}_emails`] = uniqueEmails.join(', ');
          }
          if (person.mail_address) {
            cleanRow[`${prefix}_mail_address`] = person.mail_address;
          }
          if (person.mail_city) {
            cleanRow[`${prefix}_mail_city`] = person.mail_city;
          }
          if (person.mail_state) {
            cleanRow[`${prefix}_mail_state`] = person.mail_state;
          }
          if (person.mail_zip) {
            cleanRow[`${prefix}_mail_zip`] = person.mail_zip;
          }

          const tag =
            person.role === 'relative'
              ? `Rel ${person.index}`
              : `Assoc ${person.index}`;
          const displayName =
            [fname, lname].filter(Boolean).join(' ') || person.fullname || 'Unnamed';
          const counts = [
            uniquePhones.length > 0 ? `${uniquePhones.length}p` : '',
            uniqueEmails.length > 0 ? `${uniqueEmails.length}e` : '',
          ]
            .filter(Boolean)
            .join('/');

          previewSummaryParts.push(
            `${tag}: ${displayName}${counts ? ` (${counts})` : ''}`
          );
        });

      if (previewSummaryParts.length > 0) {
        cleanRow._auto_contacts_summary = previewSummaryParts.join(' • ');
      }

      return cleanRow;
    });

    setPreviewData(sanitizedRows);
    setStep(3);
  };

  // THE UPGRADED DATABASE INJECTION ENGINE
  const handleFinalImport = async () => {
    setIsUploading(true);
    setErrorMsg('');

    try {
      const finalPayload = previewData.map((row) => {
        const formattedRow: any = {
          company_id: profile.company_id,
          custom_fields: {},
        };

        Object.entries(row).forEach(([key, value]) => {
          if (key === '_auto_contacts_summary') return;
          if (key.startsWith('custom_')) {
            formattedRow.custom_fields[key] = value;
          } else {
            formattedRow[key] = value;
          }
        });

        return formattedRow;
      });

      const { error } = await supabase.from('claims').insert(finalPayload);

      if (error) throw error;

      setStep(4);
    } catch (err: any) {
      console.error('Import failed:', err);
      setErrorMsg(`Database rejection: ${err.message}`);
      setStep(3);
    } finally {
      setIsUploading(false);
    }
  };

  const resetWizard = () => {
    setStep(1);
    setFile(null);
    setCsvHeaders([]);
    setParsedData([]);
    setFieldMapping({});
    setCustomFields([]);
    setPreviewData([]);
    setShowWarningModal(false);
    setShowAutoDetectedDetails(false);
    setErrorMsg('');
  };

  const mappedFields = combinedFields.filter(
    (field) => fieldMapping[field.key] && fieldMapping[field.key].length > 0
  );

  const hasAutoContactsInPreview = previewData.some(
    (row) => Boolean(row._auto_contacts_summary)
  );

  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center text-slate-400">
        <div className="animate-spin w-8 h-8 border-4 border-indigo-500 border-t-transparent rounded-full mb-4"></div>
        <p>Decrypting Workspace...</p>
      </div>
    );
  }

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center overflow-y-auto relative">
      {/* Dynamic Header */}
      <header className="w-full bg-slate-900 border-b border-slate-800 px-6 py-4 flex items-center justify-between mb-8">
        <div className="flex items-center gap-3">
          <div className="bg-indigo-900/50 p-2 rounded-lg border border-indigo-500/30">
            <ShieldCheck className="w-6 h-6 text-indigo-400" />
          </div>
          <div>
            <h1 className="font-bold text-lg leading-tight">Tessa CRM Engine</h1>
            <p className="text-xs text-slate-400">{companyName} Workspace</p>
          </div>
        </div>
        <button
          onClick={() => supabase.auth.signOut().then(() => router.push('/login'))}
          className="text-slate-400 hover:text-red-400 text-sm font-medium flex items-center gap-2"
        >
          <LogOut className="w-4 h-4" /> Sign Out
        </button>
      </header>

      {/* Warning Modal */}
      {showWarningModal && (
        <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-amber-500/50 rounded-2xl max-w-lg w-full p-6 shadow-2xl shadow-amber-900/20">
            <div className="flex items-center gap-3 mb-4 text-amber-500">
              <AlertTriangle className="w-8 h-8" />
              <h2 className="text-xl font-bold">Unmapped Columns Detected</h2>
            </div>
            <p className="text-slate-300 text-sm mb-4">
              You have <strong className="text-white">{unmappedHeadersList.length}</strong> columns in your CSV that are not mapped to any CRM field. If you ignore this, that data will not be imported.
            </p>
            <div className="bg-slate-950 border border-slate-800 rounded-lg p-3 max-h-32 overflow-y-auto mb-6 text-xs text-slate-400 custom-scrollbar">
              {unmappedHeadersList.join(' • ')}
            </div>
            <div className="flex flex-col gap-3">
              <button
                onClick={autoCreateCustomFieldsForUnmapped}
                className="w-full bg-amber-600 hover:bg-amber-500 text-white font-semibold py-2.5 rounded-xl transition-colors"
              >
                Auto-Create Custom Fields for Them
              </button>
              <div className="flex gap-3">
                <button
                  onClick={() => setShowWarningModal(false)}
                  className="flex-1 bg-slate-800 hover:bg-slate-700 text-white py-2.5 rounded-xl transition-colors text-sm"
                >
                  Go Back
                </button>
                <button
                  onClick={() => processPreviewData(combinedFields, fieldMapping)}
                  className="flex-1 bg-indigo-600/20 hover:bg-indigo-600/40 text-indigo-300 py-2.5 rounded-xl transition-colors text-sm"
                >
                  Ignore & Continue
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="max-w-6xl w-full px-8 text-center">
        <h1 className="text-3xl font-bold tracking-tight text-white mb-2">
          Data Import Engine
        </h1>
        <p className="text-slate-400">
          Clean, sanitize, map, and preview records before injecting them into the central database.
        </p>

        {errorMsg && (
          <div className="bg-red-950/50 border border-red-900 rounded-xl p-4 mt-6 flex items-start gap-3 text-left">
            <AlertTriangle className="w-5 h-5 text-red-500 flex-shrink-0 mt-0.5" />
            <p className="text-red-300 text-sm">{errorMsg}</p>
          </div>
        )}
      </div>

      <div className="max-w-6xl w-full mx-8 my-8 flex justify-between items-center bg-slate-900 border border-slate-800 rounded-xl p-4 text-xs sm:text-sm">
        <div className={`flex items-center gap-2 ${step >= 1 ? 'text-indigo-400 font-semibold' : 'text-slate-500'}`}>
          <div className="w-8 h-8 rounded-full bg-indigo-900/50 border border-indigo-500 flex items-center justify-center flex-shrink-0">1</div>
          <span className="hidden sm:inline">Upload CSV</span>
        </div>
        <ArrowRight className="w-4 h-4 text-slate-600 flex-shrink-0" />
        <div className={`flex items-center gap-2 ${step >= 2 ? 'text-indigo-400 font-semibold' : 'text-slate-500'}`}>
          <div className="w-8 h-8 rounded-full bg-indigo-900/50 border border-indigo-500 flex items-center justify-center flex-shrink-0">2</div>
          <span className="hidden sm:inline">Map Fields</span>
        </div>
        <ArrowRight className="w-4 h-4 text-slate-600 flex-shrink-0" />
        <div className={`flex items-center gap-2 ${step >= 3 ? 'text-indigo-400 font-semibold' : 'text-slate-500'}`}>
          <div className="w-8 h-8 rounded-full bg-indigo-900/50 border border-indigo-500 flex items-center justify-center flex-shrink-0">3</div>
          <span className="hidden sm:inline">Preview Data</span>
        </div>
        <ArrowRight className="w-4 h-4 text-slate-600 flex-shrink-0" />
        <div className={`flex items-center gap-2 ${step === 4 ? 'text-indigo-400 font-semibold' : 'text-slate-500'}`}>
          <div className="w-8 h-8 rounded-full bg-indigo-900/50 border border-indigo-500 flex items-center justify-center flex-shrink-0">4</div>
          <span className="hidden sm:inline">Complete</span>
        </div>
      </div>

      <div className="max-w-6xl w-full mx-8 mb-16 bg-slate-900 border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-2xl">
        {step === 1 && (
          <>
            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={`relative border-2 border-dashed rounded-2xl p-8 text-center transition-colors ${
                isDragging
                  ? 'border-indigo-500 bg-indigo-950/20'
                  : 'border-slate-700 bg-slate-900 hover:border-indigo-500/60'
              }`}
            >
              <input
                type="file"
                accept=".csv"
                onChange={(e) => e.target.files?.[0] && processFile(e.target.files[0])}
                className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
              />

              <Upload className="w-12 h-12 text-indigo-400 mx-auto mb-4" />
              <h3 className="text-xl font-medium text-white">
                {isDragging ? 'Drop Spreadsheet Here' : 'Upload CSV File'}
              </h3>
              <p className="text-slate-400 text-sm mt-1">
                Drag and drop your file here, or click to browse
              </p>
              <div className="bg-indigo-600 hover:bg-indigo-500 text-white text-xs px-4 py-2 rounded-xl mt-4 inline-block cursor-pointer">
                Select File
              </div>
            </div>

            <div className="mt-4 flex justify-center relative z-10">
              <Link
                href="/dashboard"
                className="px-5 py-2.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 text-xs font-semibold rounded-xl transition flex items-center gap-2 shadow-md"
              >
                <span>✕ Cancel & Skip to Dashboard</span>
              </Link>
            </div>
          </>
        )}

        {step === 2 && (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4 mb-6">
              <div>
                <h3 className="text-lg font-semibold text-white flex items-center gap-2">
                  <FileSpreadsheet className="w-5 h-5 text-indigo-400" />
                  {file?.name}
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  {parsedData.length} records detected • Core fields auto-matched where possible
                </p>
              </div>
              <div className="flex gap-4">
                <button
                  onClick={addCustomField}
                  className="text-xs text-indigo-400 hover:text-indigo-300 flex items-center gap-1 bg-indigo-950/30 px-3 py-1.5 rounded-lg border border-indigo-900/50 transition-colors"
                >
                  <Plus className="w-3 h-3" /> Add Custom Field
                </button>
                <button
                  onClick={resetWizard}
                  className="text-xs text-slate-400 hover:text-white flex items-center gap-1"
                >
                  <RefreshCw className="w-3 h-3" /> Start Over
                </button>
              </div>
            </div>

            {/* INTELLIGENT RELATIVES & ASSOCIATES AUTO-PARSER BANNER */}
            <div className="mb-6 bg-emerald-950/20 border border-emerald-500/30 rounded-xl p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="bg-emerald-500/20 p-2 rounded-lg text-emerald-400 shrink-0 mt-0.5">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-white flex items-center gap-2">
                      Intelligent Contact Auto-Parser Active
                    </h4>
                    {detectedContactColumns.length > 0 ? (
                      <p className="text-xs text-slate-300 mt-1">
                        Automatically detected{' '}
                        <span className="text-emerald-400 font-semibold">
                          {detectionStats.relativesCount} Relative{detectionStats.relativesCount === 1 ? '' : 's'}
                        </span>
                        {detectionStats.associatesCount > 0 && (
                          <>
                            {' & '}
                            <span className="text-emerald-400 font-semibold">
                              {detectionStats.associatesCount} Associate{detectionStats.associatesCount === 1 ? '' : 's'}
                            </span>
                          </>
                        )}{' '}
                        across{' '}
                        <span className="text-white font-semibold">
                          {detectionStats.activeColsCount} CSV column{detectionStats.activeColsCount === 1 ? '' : 's'}
                        </span>{' '}
                        ({detectionStats.phoneCols} phone, {detectionStats.emailCols} email). No manual mapping needed for them.
                      </p>
                    ) : (
                      <p className="text-xs text-slate-400 mt-1">
                        Any Relative (1–N) or Associate (1–N) columns in your spreadsheet are automatically parsed and routed without manual mapping.
                      </p>
                    )}
                  </div>
                </div>

                {detectedContactColumns.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowAutoDetectedDetails((prev) => !prev)}
                    className="text-xs font-semibold text-emerald-300 hover:text-white bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors"
                  >
                    <Users className="w-3.5 h-3.5" />
                    {showAutoDetectedDetails
                      ? 'Hide Auto-Mapped Columns'
                      : `Inspect ${detectedContactColumns.length} Detected Columns`}
                  </button>
                )}
              </div>

              {showAutoDetectedDetails && detectedContactColumns.length > 0 && (
                <div className="mt-4 pt-3 border-t border-emerald-500/20 max-h-48 overflow-y-auto custom-scrollbar grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {detectedContactColumns.map((col) => (
                    <div
                      key={col.header}
                      className="bg-slate-950/90 border border-slate-800 rounded-lg px-3 py-2 text-xs flex items-center justify-between gap-2"
                    >
                      <span className="text-slate-300 truncate" title={col.header}>
                        {col.header}
                      </span>
                      <span
                        className={`shrink-0 font-mono text-[11px] px-2 py-0.5 rounded ${
                          col.subField === 'ignored_meta'
                            ? 'bg-slate-800 text-slate-500'
                            : 'bg-emerald-500/15 text-emerald-300'
                        }`}
                      >
                        {col.targetDisplay}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* STREAMLINED CORE & CUSTOM FIELDS GRID */}
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 mb-8 max-h-[55vh] overflow-y-auto pr-2 custom-scrollbar">
              {combinedFields.map((field) => (
                <div
                  key={field.key}
                  className={`flex flex-col bg-slate-950 p-4 rounded-xl border ${
                    field.isMulti
                      ? 'border-indigo-900/40 bg-indigo-950/10'
                      : 'border-slate-800'
                  }`}
                >
                  <label
                    className="text-xs font-semibold text-slate-400 mb-2 truncate"
                    title={field.label}
                  >
                    {field.label}
                  </label>

                  {field.isMulti ? (
                    <MultiSelectDropdown
                      options={csvHeaders}
                      selectedValues={fieldMapping[field.key] || []}
                      onChange={(vals) => handleMappingChange(field.key, vals)}
                    />
                  ) : (
                    <select
                      value={fieldMapping[field.key]?.[0] || ''}
                      onChange={(e) =>
                        handleMappingChange(
                          field.key,
                          e.target.value ? [e.target.value] : []
                        )
                      }
                      className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-slate-200 focus:outline-none focus:border-indigo-500 w-full"
                    >
                      <option value="">-- Unmapped --</option>
                      {csvHeaders.map((header) => (
                        <option key={header} value={header}>
                          {header}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              ))}
            </div>

            <button
              onClick={validateMappingsAndProceed}
              className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-bold py-3.5 rounded-xl transition-all shadow-lg shadow-indigo-600/30 flex items-center justify-center gap-2"
            >
              <Eye className="w-5 h-5" />
              Verify & Generate Preview
            </button>
          </div>
        )}

        {step === 3 && (
          <div className="w-full">
            <div className="mb-6">
              <h3 className="text-xl font-bold text-white mb-2">
                Review Data Consolidation
              </h3>
              <p className="text-sm text-slate-400">
                Review your first 5 records below to verify core fields, merged phones, email links, and auto-parsed Relatives & Associates.
              </p>
            </div>

            <div className="overflow-x-auto border border-slate-700 rounded-xl mb-8 bg-slate-950 custom-scrollbar">
              <table className="w-full text-sm text-left text-slate-300 whitespace-nowrap">
                <thead className="bg-slate-800 text-slate-400">
                  <tr>
                    {mappedFields.map((field) => (
                      <th
                        key={field.key}
                        className="px-4 py-3 font-medium border-b border-slate-700"
                      >
                        {field.label}
                      </th>
                    ))}
                    {hasAutoContactsInPreview && (
                      <th className="px-4 py-3 font-medium border-b border-slate-700 text-emerald-300">
                        Auto-Parsed Relatives & Associates
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {previewData.length > 0 ? (
                    previewData.slice(0, 5).map((row, idx) => (
                      <tr
                        key={idx}
                        className="border-b border-slate-800/50 hover:bg-slate-800/40"
                      >
                        {mappedFields.map((field) => (
                          <td key={field.key} className="px-4 py-3">
                            {field.key.includes('email') && row[field.key] ? (
                              <div className="flex gap-2 flex-wrap">
                                {row[field.key].split(', ').map((email: string) => (
                                  <a
                                    key={email}
                                    href={`mailto:${email}`}
                                    className="text-blue-400 hover:text-blue-300 underline"
                                  >
                                    {email}
                                  </a>
                                ))}
                              </div>
                            ) : row[field.key] ? (
                              row[field.key].toString()
                            ) : (
                              <span className="text-slate-600">-</span>
                            )}
                          </td>
                        ))}
                        {hasAutoContactsInPreview && (
                          <td className="px-4 py-3 text-xs text-emerald-300 max-w-md truncate" title={row._auto_contacts_summary || ''}>
                            {row._auto_contacts_summary || (
                              <span className="text-slate-600">-</span>
                            )}
                          </td>
                        )}
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td
                        colSpan={(mappedFields.length || 1) + (hasAutoContactsInPreview ? 1 : 0)}
                        className="px-4 py-8 text-center text-slate-500"
                      >
                        No valid data could be previewed. Please check your CSV contents.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex gap-4">
              <button
                onClick={() => setStep(2)}
                disabled={isUploading}
                className="w-1/4 bg-slate-800 hover:bg-slate-700 text-white font-semibold py-3 rounded-xl transition-all flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <ArrowLeft className="w-5 h-5" />
                Back
              </button>
              <button
                onClick={handleFinalImport}
                disabled={isUploading}
                className="w-3/4 bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-3 rounded-xl transition-all shadow-lg shadow-emerald-600/30 flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Database className="w-5 h-5" />
                {isUploading
                  ? 'Securing Data to Vault...'
                  : `Commit ${parsedData.length} Records to Database`}
              </button>
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="text-center py-12">
            <CheckCircle className="w-20 h-20 text-emerald-400 mx-auto mb-6" />
            <h3 className="text-3xl font-bold text-white mb-3">
              System Sync Complete
            </h3>
            <p className="text-slate-400 text-base mb-8 max-w-lg mx-auto">
              {parsedData.length} records have been securely mapped, sanitized, stamped with your Company ID, and structurally secured in the Supabase backend.
            </p>

            <div className="flex justify-center gap-4">
              <button
                onClick={resetWizard}
                className="bg-slate-800 hover:bg-slate-700 text-white px-8 py-3 rounded-xl text-sm font-medium transition-colors border border-slate-700 hover:border-slate-600"
              >
                Process Another Export
              </button>
              <button
                onClick={() => router.push('/dashboard')}
                className="px-8 py-3 rounded-xl font-bold bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg shadow-indigo-600/30 transition-all text-sm"
              >
                Proceed to Dashboard
              </button>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}