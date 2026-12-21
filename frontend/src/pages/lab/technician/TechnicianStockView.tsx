// Lab technician · Lab stock (central inventory plan §14.2): the Lab Store's stock from the ledger, record reagent use
// at the bench, request more from the Central Store, receive what arrives.
import React from 'react';
import { DepartmentStockSection } from '../../../components/inventory/DepartmentStockSection';
import type { TechnicianViewProps } from './technicianUi';

export const TechnicianStockView: React.FC<TechnicianViewProps> = ({ notify }) => <DepartmentStockSection department="LAB" notify={notify} canRecordUse />;
