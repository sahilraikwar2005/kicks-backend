import Joi from 'joi';

export const checkoutSchema = Joi.object({
  addressId: Joi.string().hex().length(24).required(),
  email: Joi.string().trim().email({ tlds: { allow: false } }).max(254).optional().allow(''),
});
