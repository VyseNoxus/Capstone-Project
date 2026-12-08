import { PoolClient } from 'pg';

/**
 * Next human-readable record code, e.g. RR-2026-004, from the shared grc_number_sequences table.
 * Imported records keep their own codes, so a generated code that is already taken is skipped.
 */
export const nextRecordCode = async (
  client: PoolClient,
  prefix: string,
  sequenceName: string,
  table: string,
  column: string
): Promise<string> => {
  const year = new Date().getFullYear();
  for (let attempt = 0; attempt < 1000; attempt++) {
    const res = await client.query<{ next_value: string }>(`
      INSERT INTO grc_number_sequences (sequence_key, next_value)
      VALUES ($1, 2)
      ON CONFLICT (sequence_key) DO UPDATE SET
        next_value = grc_number_sequences.next_value + 1,
        updated_at = CURRENT_TIMESTAMP
      RETURNING next_value
    `, [`${sequenceName}:${year}`]);
    const code = `${prefix}-${year}-${String(Number(res.rows[0].next_value) - 1).padStart(3, '0')}`;
    const taken = await client.query(`SELECT 1 FROM ${table} WHERE ${column} = $1`, [code]);
    if (taken.rows.length === 0) return code;
  }
  throw new Error(`Could not allocate a free ${prefix} code`);
};
