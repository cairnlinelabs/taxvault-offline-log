/* ============================================================================
   TaxVault Configuration: Country Presets, Categories, Constants
   ============================================================================ */

(function (global) {
  'use strict';

  const COUNTRY_PRESETS = {
    US_IRS: {
      id: 'US_IRS',
      label: 'US IRS',
      fullName: 'United States (IRS)',
      currencyCode: 'USD',
      currencySymbol: '$',
      distanceUnit: 'mi',
      defaultMileageRate: 0.70,
      badge: 'US • IRS',
    },
    UK_HMRC: {
      id: 'UK_HMRC',
      label: 'UK HMRC',
      fullName: 'United Kingdom (HMRC)',
      currencyCode: 'GBP',
      currencySymbol: '£',
      distanceUnit: 'mi',
      defaultMileageRate: 0.45,
      badge: 'UK • HMRC',
    },
    AU_ATO: {
      id: 'AU_ATO',
      label: 'Australia ATO',
      fullName: 'Australia (ATO)',
      currencyCode: 'AUD',
      currencySymbol: 'A$',
      distanceUnit: 'km',
      defaultMileageRate: 0.88,
      badge: 'AU • ATO',
    },
    CA_CRA: {
      id: 'CA_CRA',
      label: 'Canada CRA',
      fullName: 'Canada (CRA)',
      currencyCode: 'CAD',
      currencySymbol: 'C$',
      distanceUnit: 'km',
      defaultMileageRate: 0.72,
      badge: 'CA • CRA',
    },
  };

  const TAX_CATEGORIES = [
    { id: 'Fuel', label: 'Fuel', color: '#059669' },
    { id: 'Meals', label: 'Meals', color: '#0EA5E9' },
    { id: 'Supplies', label: 'Supplies', color: '#6366F1' },
    { id: 'Equipment', label: 'Equipment', color: '#0F172A' },
    { id: 'Software', label: 'Software', color: '#8B5CF6' },
    { id: 'Travel', label: 'Travel', color: '#F59E0B' },
    { id: 'Home Office', label: 'Home Office', color: '#14B8A6' },
    { id: 'Other', label: 'Other', color: '#64748B' },
  ];

  const PAYMENT_METHODS = ['Card', 'Cash', 'Bank'];

  const TAX_YEARS = [2025, 2026, 2027];

  const FREE_LIMITS = {
    receipts: 25,
    trips: 25,
  };

  const IMAGE_CONFIG = {
    maxWidth: 1200,
    jpegQuality: 0.75,
  };

  const DEFAULT_SETTINGS = {
    countryPreset: 'US_IRS',
    taxYear: 2026,
    mileageRate: COUNTRY_PRESETS.US_IRS.defaultMileageRate,
    currencySymbol: COUNTRY_PRESETS.US_IRS.currencySymbol,
    currencyCode: COUNTRY_PRESETS.US_IRS.currencyCode,
    distanceUnit: COUNTRY_PRESETS.US_IRS.distanceUnit,
    businessName: '',
    proUnlocked: false,
    receiptSeq: 0,
    tripSeq: 0,
  };

  const STORAGE_KEYS = {
    SETTINGS: 'taxvault_settings_v1',
    RECEIPTS: 'taxvault_receipts_v1',
    TRIPS: 'taxvault_trips_v1',
  };

  global.TaxVaultConfig = {
    COUNTRY_PRESETS,
    TAX_CATEGORIES,
    PAYMENT_METHODS,
    TAX_YEARS,
    FREE_LIMITS,
    IMAGE_CONFIG,
    DEFAULT_SETTINGS,
    STORAGE_KEYS,
    PRO_SKU: 'taxvault_pro_lifetime',
    PRO_PRICE_LABEL: '$6.99',
    BACKUP_VERSION: 1,
  };
})(window);
