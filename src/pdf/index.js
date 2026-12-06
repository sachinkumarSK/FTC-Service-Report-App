// The PDFs with the Fluidtec logo built in (the logo is bundled into the app).
import logo from '../assets/logo.png?inline';
import { buildServicePdf, buildStaffPdf, buildTeamPdf } from './srPdf.js';

export const servicePdf = (r, settings) => buildServicePdf(r, settings, { logo }).output('blob');
export const staffPdf = (name, reports, period, settings) => buildStaffPdf(name, reports, period, settings, { logo }).output('blob');
export const teamPdf = (reports, period, settings) => buildTeamPdf(reports, period, settings, { logo }).output('blob');
