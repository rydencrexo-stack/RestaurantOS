export type EmployeeRole = 'owner' | 'manager' | 'waiter' | 'cashier' | 'kitchen';

export type TableStatus = 'empty' | 'occupied' | 'reserved' | 'cleaning';

export type DietaryType = 'veg' | 'non_veg' | 'egg' | 'vegan' | 'unknown';

export type OrderStatus =
  | 'new'
  | 'accepted'
  | 'preparing'
  | 'ready'
  | 'served'
  | 'completed'
  | 'cancelled';

export type TableSessionStatus = 'active' | 'ordering_closed' | 'closed';

export type PaymentMethod = 'cash' | 'upi' | 'card' | 'other';

export type PaymentStatus = 'pending' | 'partial' | 'paid' | 'refunded';

export type WhatsAppStatus = 'not_sent' | 'sent' | 'failed';

export type ReservationStatus =
  | 'pending'
  | 'confirmed'
  | 'seated'
  | 'completed'
  | 'cancelled'
  | 'no_show';

export type AttendanceStatus = 'present' | 'late' | 'checked_out' | 'leave';

export interface MenuVariant {
  name: string;
  price: number;
}

export interface MenuAddOn {
  name: string;
  price: number;
}

export interface ScannedMenuItem {
  tempId: string;
  name: string;
  description: string;
  category: string;
  price: number;
  dietary: DietaryType;
  variants: MenuVariant[];
  addOns: MenuAddOn[];
  notes?: string;
  needsReview: boolean;
  reviewReason?: string;
  included: boolean;
}

export interface InvoiceConfig {
  invoicePrefix?: string;
  headerTitle?: string;
  enableTax?: boolean;
  taxLabel?: string;
  enableServiceCharge?: boolean;
  serviceChargeLabel?: string;
  enableCustomCharge?: boolean;
  customChargeLabel?: string;
  customChargeType?: 'percent' | 'flat';
  customChargeValue?: number;
  taxAfterDiscount?: boolean;
  roundOffTotal?: boolean;
  showAddress?: boolean;
  showGstNumber?: boolean;
  showCustomerDetails?: boolean;
  showTableNumber?: boolean;
}

export interface Restaurant {
  id: string;
  ownerId: string;
  name: string;
  logoUrl?: string;
  address?: string;
  phone?: string;
  email?: string;
  ownerName?: string;
  restaurantType?: string;
  openingHours?: string;
  closingHours?: string;
  currencySymbol: string;
  gstRate: number;
  gstNumber?: string;
  serviceChargeRate: number;
  cancellationPolicy?: string;
  refundPolicy?: string;
  reservationPolicy?: string;
  billingNotes?: string;
  invoiceConfig?: InvoiceConfig;
  termsAccepted?: boolean;
  termsAcceptedAt?: string;
  paymentMethods: PaymentMethod[];
  onboardingCompleted: boolean;
  branchCode?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type PermissionKey =
  | 'dashboard'
  | 'waiterOrders'
  | 'attendance'
  | 'tables'
  | 'orders'
  | 'kitchen'
  | 'billing'
  | 'menu'
  | 'reservations'
  | 'inventory'
  | 'employees'
  | 'analytics'
  | 'settings';

export type StaffPermissions = Record<PermissionKey, boolean>;

export interface UserProfile {
  uid: string;
  displayName: string;
  role: EmployeeRole;
  restaurantId: string;
  isActive: boolean;
  permissions?: Partial<StaffPermissions>;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RestaurantMember {
  id: string;
  uid: string;
  restaurantId: string;
  fullName: string;
  username?: string;
  email?: string;
  phone?: string;
  role: EmployeeRole;
  permissions?: Partial<StaffPermissions>;
  shiftStart?: string;
  shiftEnd?: string;
  isActive: boolean;
  inviteId?: string;
  inviteCode?: string;
  inviteStatus?: 'pending' | 'accepted' | 'revoked';
  memberRecordId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StaffInvite {
  id: string;
  inviteCode: string;
  restaurantId: string;
  restaurantName: string;
  memberId: string;
  emailLower: string;
  fullName: string;
  phone?: string;
  role: Exclude<EmployeeRole, 'owner'>;
  permissions?: Partial<StaffPermissions>;
  shiftStart?: string;
  shiftEnd?: string;
  status: 'pending' | 'accepted' | 'revoked';
  acceptedByUid?: string;
  acceptedAt?: unknown;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DiningTable {
  id: string;
  restaurantId: string;
  tableNumber: string;
  label?: string;
  capacity: number;
  section?: string;
  qrCodeValue: string;
  status: TableStatus;
  activeSessionId?: string;
  mergedWithTableId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MenuCategory {
  id: string;
  restaurantId: string;
  name: string;
  sortOrder: number;
  createdAt?: unknown;
}

export interface MenuItem {
  id: string;
  restaurantId: string;
  categoryId?: string;
  categoryName: string;
  name: string;
  description?: string;
  price: number;
  hasHalfFull?: boolean;
  halfPrice?: number;
  fullPrice?: number;
  dietary: DietaryType;
  variants?: MenuVariant[];
  addOns?: MenuAddOn[];
  recipe?: Array<{ ingredientId: string; ingredientName: string; quantityPerServing: number; unit: string }>;
  isAvailable: boolean;
  imageUrl?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface OrderItem {
  menuItemId: string;
  name: string;
  portion?: 'half' | 'full' | 'regular';
  unitPrice: number;
  quantity: number;
  variantName?: string;
  addOns?: string[];
  specialInstructions?: string;
  lineTotal: number;
  kitchenStatus: 'new' | 'preparing' | 'ready';
}

export interface TableSession {
  id: string;
  restaurantId: string;
  tableId: string;
  tableNumber: string;
  customerName: string;
  customerPhone: string;
  status: TableSessionStatus;
  openedBy: string;
  orderCount: number;
  runningSubtotal: number;
  openedAt?: unknown;
  updatedAt?: unknown;
  closedAt?: unknown;
}

export interface Order {
  id: string;
  orderNumber: string;
  restaurantId: string;
  sessionId: string;
  tableId: string;
  tableNumber: string;
  customerName: string;
  customerPhone?: string;
  status: OrderStatus;
  items: OrderItem[];
  subtotal: number;
  notes?: string;
  cancelReason?: string;
  createdBy: string;
  createdByName?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  clientSyncId?: string;
}

export interface Invoice {
  id: string;
  invoiceNumber: string;
  restaurantId: string;
  sessionId: string;
  tableId: string;
  tableNumber: string;
  customerName: string;
  customerPhone: string;
  items: Array<{
    name: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }>;
  subtotal: number;
  discountPercent: number;
  discountAmount: number;
  gstRate: number;
  gstAmount: number;
  taxLabel?: string;
  serviceChargeRate: number;
  serviceChargeAmount: number;
  serviceChargeLabel?: string;
  customChargeLabel?: string;
  customChargeAmount?: number;
  roundOffAmount?: number;
  headerTitle?: string;
  footerNote?: string;
  totalAmount: number;
  paidAmount: number;
  refundedAmount: number;
  paymentStatus: PaymentStatus;
  whatsappStatus: WhatsAppStatus;
  whatsappMessage?: string;
  whatsappSentAt?: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PaymentRecord {
  id: string;
  invoiceId: string;
  restaurantId: string;
  amount: number;
  method: PaymentMethod;
  reference?: string;
  isRefund?: boolean;
  refundReason?: string;
  recordedBy: string;
  recordedByName?: string;
  createdAt?: unknown;
}

export interface AttendanceRecord {
  id: string;
  restaurantId: string;
  employeeUid: string;
  employeeName: string;
  date: string;
  checkInTime?: string;
  checkOutTime?: string;
  workingMinutes?: number;
  status: AttendanceStatus;
  notes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Reservation {
  id: string;
  restaurantId: string;
  tableId: string;
  tableNumber: string;
  customerName: string;
  customerPhone: string;
  reservationDate: string;
  reservationTime: string;
  guests: number;
  notes?: string;
  status: ReservationStatus;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface InventoryItem {
  id: string;
  restaurantId: string;
  name: string;
  unit: string;
  quantity: number;
  lowStockThreshold: number;
  lastMovementNote?: string;
  updatedAt?: unknown;
  createdAt?: unknown;
}

export interface StockMovement {
  id: string;
  restaurantId: string;
  ingredientId: string;
  ingredientName: string;
  delta: number;
  reason: string;
  actorUid: string;
  actorName: string;
  createdAt?: unknown;
}

export interface Expense {
  id: string;
  restaurantId: string;
  category: string;
  description: string;
  amount: number;
  expenseDate: string;
  recordedBy: string;
  recordedByName?: string;
  createdAt?: unknown;
}

export interface AuditLog {
  id: string;
  restaurantId: string;
  actorUid: string;
  actorName: string;
  action: string;
  entityType: string;
  entityId?: string;
  summary: string;
  createdAt?: unknown;
}
