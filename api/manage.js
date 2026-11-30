
import { timingSafeEqual } from 'node:crypto';
import { database, reply } from './_db.js';

const clean = (v, max) =>
  typeof v === 'string' ? v.trim().slice(0, max) : '';

function equalSecrets(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

const columns = [
  'request_id',
  'item_id',
  'requester_name',
  'requester_email',
  'phone_number',
  'incident_ticket_number',
  'region',
  'quantity_requested',
  'problem_description',
  'remark',
  'request_date',
  'request_status',
  'updated_at'
].join(',');

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return reply(res, 405, { error: 'Method not allowed' });
  }

  try {
    const b = req.body || {};
    const code = process.env.STAFF_ACCESS_CODE;

    if (!code) {
      throw new Error('Missing STAFF_ACCESS_CODE');
    }

    if (!equalSecrets(b.access_code || '', code)) {
      return reply(res, 403, {
        error: 'Invalid staff access code'
      });
    }

    const request_id = Number(b.request_id);
    const action = b.action;

    if (
      !Number.isSafeInteger(request_id) ||
      request_id <= 0 ||
      !['read', 'update', 'delete'].includes(action)
    ) {
      return reply(res, 400, {
        error: 'Invalid request ID or action'
      });
    }

    const db = database();

    // Manage fictional CRUD demo requests only.
    const { data: record, error: readError } = await db
      .from('stock_request')
      .select(columns)
      .eq('request_id', request_id)
      .like('incident_ticket_number', 'TEST-CRUD-%')
      .maybeSingle();

    if (readError) throw readError;

    if (!record) {
      return reply(res, 404, {
        error: 'Demo request not found'
      });
    }

    // READ
    if (action === 'read') {
      return reply(res, 200, {
        request: record
      });
    }

    if (record.request_status !== 'Pending') {
      return reply(res, 409, {
        error: 'Only Pending requests can be edited or deleted'
      });
    }

    // UPDATE
    if (action === 'update') {
      const quantity_requested = Number(b.quantity_requested);
      const problem_description =
        clean(b.problem_description, 2000);
      const remark = clean(b.remark, 500);

      if (
        !Number.isSafeInteger(quantity_requested) ||
        quantity_requested <= 0 ||
        !problem_description
      ) {
        return reply(res, 400, {
          error: 'Enter valid quantity and problem description'
        });
      }

      const { data: item, error: itemError } = await db
        .from('item')
        .select('quantity_available')
        .eq('item_id', record.item_id)
        .maybeSingle();

      if (itemError) throw itemError;

      if (!item) {
        return reply(res, 404, {
          error: 'Item not found'
        });
      }

      if (quantity_requested > item.quantity_available) {
        return reply(res, 400, {
          error: 'Requested quantity exceeds available stock'
        });
      }

      const { data, error } = await db
        .from('stock_request')
        .update({
          quantity_requested,
          problem_description,
          remark,
          updated_at: new Date().toISOString()
        })
        .eq('request_id', request_id)
        .like('incident_ticket_number', 'TEST-CRUD-%')
        .eq('request_status', 'Pending')
        .select(columns)
        .maybeSingle();

      if (error) throw error;

      if (!data) {
        return reply(res, 409, {
          error: 'Request changed. Please try again.'
        });
      }

      return reply(res, 200, {
        success: true,
        request: data
      });
    }

    // DELETE
    const { data, error } = await db
      .from('stock_request')
      .delete()
      .eq('request_id', request_id)
      .like('incident_ticket_number', 'TEST-CRUD-%')
      .eq('request_status', 'Pending')
      .select('request_id')
      .maybeSingle();

    if (error) throw error;

    if (!data) {
      return reply(res, 409, {
        error: 'Request changed. Please try again.'
      });
    }

    return reply(res, 200, {
      success: true,
      deleted_request_id: data.request_id
    });

  } catch (err) {
    console.error('Manage API failed:', err.message);

    return reply(res, 500, {
      error: 'Unable to manage request'
    });
  }
}
